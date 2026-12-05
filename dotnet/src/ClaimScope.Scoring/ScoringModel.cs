using System.Text.Json;

namespace ClaimScope.Scoring;

/// <summary>
/// A validated, compiled gradient-boosted tree model: the .NET counterpart of the TypeScript scorer
/// in web/lib/model/score.ts. Given a feature vector it returns the raw log-odds (the sum of the
/// leaf values reached), the calibrated probability (sigmoid, then a piecewise-linear isotonic map),
/// a risk band, a split conformal label and Saabas path attributions per feature. The arithmetic is
/// the same as the Python exporter's and the TypeScript scorer's, so the three agree on the golden
/// vectors to 1e-9 (Math.Exp and V8's Math.exp can differ by one ulp, which this tolerance absorbs).
/// Scoring is pure: an instance is immutable, and Score can be called from any
/// number of threads at once.
/// </summary>
public sealed class ScoringModel
{
    /// <summary>
    /// A feature whose summed attribution is smaller than this in absolute value is left out of the
    /// contributions. A true zero can come out as 1e-17 in one language and exactly 0 in another, and
    /// this keeps all of them listing the same features.
    /// </summary>
    public const double NegligibleContribution = 1e-12;

    private readonly Forest forest;
    private readonly string[] names;
    private readonly Dictionary<string, int> index;
    private readonly double[] calibrationX;
    private readonly double[] calibrationY;

    private ScoringModel(ModelBundle bundle)
    {
        Bundle = bundle;
        forest = Forest.Compile(bundle.Trees);
        names = [.. bundle.Features.Select(feature => feature.Name)];
        index = names.Select((name, i) => (name, i)).ToDictionary(pair => pair.name, pair => pair.i, StringComparer.Ordinal);
        calibrationX = [.. bundle.Calibration.X];
        calibrationY = [.. bundle.Calibration.Y];
        FeatureNames = Array.AsReadOnly(names);
    }

    /// <summary>The bundle this model was built from, after validation.</summary>
    public ModelBundle Bundle { get; }

    public string Version => Bundle.Version;

    /// <summary>Feature names in the order the trees index them.</summary>
    public IReadOnlyList<string> FeatureNames { get; }

    /// <summary>Validate the bundle and compile it. Throws ModelBundleException for a bundle that could mis-score.</summary>
    public static ScoringModel Create(ModelBundle bundle)
    {
        ArgumentNullException.ThrowIfNull(bundle);
        ModelValidator.AssertValid(bundle);
        return new ScoringModel(bundle);
    }

    /// <summary>
    /// Read, validate and compile the model bundle at path. Failing loudly is deliberate: a scorer
    /// that ran on a malformed bundle would hand investigators plausible but wrong risk scores.
    /// </summary>
    public static ScoringModel Load(string path)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(path);
        ModelBundle? bundle;
        try
        {
            using var stream = File.OpenRead(path);
            bundle = JsonSerializer.Deserialize<ModelBundle>(stream, ModelJson.Options);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or JsonException)
        {
            var missing = error is FileNotFoundException or DirectoryNotFoundException;
            var hint = missing ? "; run `uv run python -m claimscope.models` or set ClaimScope__ModelPath" : string.Empty;
            throw new ModelBundleException($"cannot read the model bundle at {path}{hint}: {error.Message}", error);
        }

        return bundle is null
            ? throw new ModelBundleException($"the model bundle at {path} is empty")
            : Create(bundle);
    }

    public bool HasFeature(string name) => index.ContainsKey(name);

    /// <summary>
    /// Score a feature vector. It must hold exactly the model's features, each a finite number;
    /// otherwise a FeatureVectorException names every unknown, missing and non-finite entry.
    /// </summary>
    public ScoreResult Score(IReadOnlyDictionary<string, double> features)
    {
        ArgumentNullException.ThrowIfNull(features);
        var x = ReadVector(features);
        var parts = new double[names.Length];
        var raw = forest.Walk(x, parts);
        var probability = Calibrate(Sigmoid(raw));
        return new ScoreResult(raw, probability, BandFor(probability), ConformalFor(probability), Collect(x, parts));
    }

    /// <summary>Logistic function that never exponentiates a large positive number.</summary>
    private static double Sigmoid(double raw)
    {
        if (raw >= 0)
        {
            return 1 / (1 + Math.Exp(-raw));
        }

        var e = Math.Exp(raw);
        return e / (1 + e);
    }

    /// <summary>Code-unit order, not culture order, so the sort matches the other implementations for every name.</summary>
    private static int ByMagnitudeThenName(FeatureContribution a, FeatureContribution b)
    {
        var byMagnitude = Math.Abs(b.Contribution).CompareTo(Math.Abs(a.Contribution));
        return byMagnitude != 0 ? byMagnitude : string.CompareOrdinal(a.Feature, b.Feature);
    }

    /// <summary>Copy the vector into model order, or throw naming every unknown, missing and non-finite entry.</summary>
    private double[] ReadVector(IReadOnlyDictionary<string, double> features)
    {
        if (features.Count != names.Length)
        {
            throw Diagnose(features);
        }

        var x = new double[names.Length];
        for (var i = 0; i < names.Length; i++)
        {
            if (!features.TryGetValue(names[i], out var value) || !double.IsFinite(value))
            {
                throw Diagnose(features);
            }

            // Adding zero turns -0 into 0, so the echoed value is written the way JSON.stringify writes it.
            x[i] = value + 0.0;
        }

        return x;
    }

    private FeatureVectorException Diagnose(IReadOnlyDictionary<string, double> features)
    {
        var unknown = features.Keys.Where(key => !index.ContainsKey(key)).ToArray();
        var missing = new List<string>();
        var nonFinite = new List<string>();
        foreach (var name in names)
        {
            if (!features.TryGetValue(name, out var value))
            {
                missing.Add(name);
            }
            else if (!double.IsFinite(value))
            {
                nonFinite.Add(name);
            }
        }

        return new FeatureVectorException(unknown, missing, nonFinite);
    }

    /// <summary>Piecewise-linear map through the knots, held flat outside the first and last knot.</summary>
    private double Calibrate(double p)
    {
        var last = calibrationX.Length - 1;
        if (p <= calibrationX[0])
        {
            return calibrationY[0];
        }

        if (p >= calibrationX[last])
        {
            return calibrationY[last];
        }

        // Invariant: x[lo] <= p < x[hi]. A p exactly on a knot lands in the segment that starts there.
        var lo = 0;
        var hi = last;
        while (hi - lo > 1)
        {
            var mid = (lo + hi) >> 1;
            if (calibrationX[mid] <= p)
            {
                lo = mid;
            }
            else
            {
                hi = mid;
            }
        }

        var t = (p - calibrationX[lo]) / (calibrationX[hi] - calibrationX[lo]);
        return calibrationY[lo] + (t * (calibrationY[hi] - calibrationY[lo]));
    }

    private Band BandFor(double p)
    {
        var bands = Bundle.Bands;
        if (p >= bands.Critical)
        {
            return Band.Critical;
        }

        if (p >= bands.High)
        {
            return Band.High;
        }

        return p >= bands.Medium ? Band.Medium : Band.Low;
    }

    /// <summary>Split conformal set on p: flag when only fraud is in the set, clear when only honest, else uncertain.</summary>
    private ConformalLabel ConformalFor(double p)
    {
        var qhat = Bundle.Conformal.Qhat;
        var includesFraud = 1 - p <= qhat;
        var includesHonest = p <= qhat;
        if (includesFraud == includesHonest)
        {
            return ConformalLabel.Uncertain;
        }

        return includesFraud ? ConformalLabel.Flag : ConformalLabel.Clear;
    }

    /// <summary>Features whose summed attribution reaches the cutoff, largest magnitude first, ties by name.</summary>
    private List<FeatureContribution> Collect(double[] x, double[] parts)
    {
        var contributions = new List<FeatureContribution>();
        for (var i = 0; i < names.Length; i++)
        {
            if (Math.Abs(parts[i]) >= NegligibleContribution)
            {
                contributions.Add(new FeatureContribution(names[i], x[i], parts[i]));
            }
        }

        contributions.Sort(ByMagnitudeThenName);
        return contributions;
    }
}
