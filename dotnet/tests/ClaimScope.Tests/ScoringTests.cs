using System.Text.Json;
using ClaimScope.Scoring;

namespace ClaimScope.Tests;

/// <summary>
/// Every expectation for the tiny bundle was worked out by hand from the trees in Bundles.cs and
/// mirrors the TypeScript scorer's tests. Raw scores and contributions are dyadic rationals, so they
/// are asserted with exact equality. Probabilities that pass through exp() are asserted to 12 places.
/// </summary>
public sealed class ScoringTests
{
    private const int Places = 12;
    private static readonly ScoringModel Tiny = ScoringModel.Create(Bundles.Tiny());

    /// <summary>Scored at raw = 0, where sigmoid is exactly 0.5, so a knot at x = 0.5 sets p exactly.</summary>
    private static readonly Dictionary<string, double> AtZero = Vector(2, 1, 3);

    public static TheoryData<string, double[], double[], double> CalibrationCases => new()
    {
        { "the first knot", [0.5, 0.75], [0.25, 0.75], 0.25 },
        { "the last knot", [0.25, 0.5], [0.25, 0.75], 0.75 },
        { "an interior knot", [0.25, 0.5, 0.75], [0.125, 0.375, 0.875], 0.375 },
        { "the middle of a segment", [0.25, 0.75], [0.5, 1], 0.75 },
    };

    public static TheoryData<double, Band, Band> BandCuts => new()
    {
        { 0.2, Band.Medium, Band.Low },
        { 0.5, Band.High, Band.Medium },
        { 0.8, Band.Critical, Band.High },
    };

    public static TheoryData<string, double, double, ConformalLabel> ConformalCases => new()
    {
        { "only fraud in the set", 0.9, 0.2, ConformalLabel.Flag },
        { "only honest in the set", 0.1, 0.2, ConformalLabel.Clear },
        { "both classes in the set", 0.5, 0.6, ConformalLabel.Uncertain },
        { "neither class in the set", 0.5, 0.3, ConformalLabel.Uncertain },
        { "p equal to qhat counts as honest", 0.25, 0.25, ConformalLabel.Clear },
        { "1 - p equal to qhat counts as fraud", 0.75, 0.25, ConformalLabel.Flag },
        { "p and 1 - p both equal to qhat", 0.5, 0.5, ConformalLabel.Uncertain },
    };

    public static TheoryData<string, double, bool> CutoffCases => new()
    {
        { "just under the cutoff", ScoringModel.NegligibleContribution * 0.999, false },
        { "exactly at the cutoff", ScoringModel.NegligibleContribution, true },
        { "just over the cutoff", ScoringModel.NegligibleContribution * 1.001, true },
        { "just under the cutoff, negative", -ScoringModel.NegligibleContribution * 0.999, false },
        { "just over the cutoff, negative", -ScoringModel.NegligibleContribution * 1.001, true },
    };

    public static TheoryData<double> NonFiniteValues => new()
    {
        double.NaN,
        double.PositiveInfinity,
        double.NegativeInfinity,
    };

    [Fact]
    public void ScoresALowRiskClaim()
    {
        var result = Tiny.Score(Vector(0.5, 0.25, 1));
        Assert.Equal(-1.25, result.Raw);
        Assert.Equal(0.17648349529619364, result.Probability, Places);
        Assert.Equal(Band.Low, result.Band);
        Assert.Equal(ConformalLabel.Clear, result.Conformal);
        AssertContributions([C("amount", 0.25, -1.25), C("speed", 0.5, -0.5)], result);
    }

    [Fact]
    public void ScoresAHighRiskClaimBreakingTiesByFeatureName()
    {
        var result = Tiny.Score(Vector(2, 2, 3));
        Assert.Equal(1, result.Raw);
        Assert.Equal(0.9043525126025086, result.Probability, Places);
        Assert.Equal(Band.Critical, result.Band);
        Assert.Equal(ConformalLabel.Flag, result.Conformal);

        // age (+0.25) and speed (-0.25) tie on magnitude; age sorts first by name but speed comes first in the model.
        AssertContributions([C("amount", 2, 0.5), C("age", 3, 0.25), C("speed", 2, -0.25)], result);
    }

    [Fact]
    public void LandsExactlyOnTheMiddleCalibrationKnotWhenRawIsZero()
    {
        var result = Tiny.Score(AtZero);
        Assert.Equal(0, result.Raw);
        Assert.Equal(0.5, result.Probability);
        Assert.Equal(Band.High, result.Band);
        Assert.Equal(ConformalLabel.Uncertain, result.Conformal);
        AssertContributions([C("amount", 1, -0.5), C("age", 3, 0.25), C("speed", 2, -0.25)], result);
    }

    [Fact]
    public void HoldsTheFirstCalibrationValueBelowTheFirstKnot()
    {
        var result = Tiny.Score(Vector(0.5, 0.25, 3));
        Assert.Equal(-2, result.Raw);
        Assert.Equal(0.0625, result.Probability);
        Assert.Equal(Band.Low, result.Band);
        Assert.Equal(ConformalLabel.Clear, result.Conformal);
        AssertContributions([C("speed", 0.5, -1.5), C("amount", 0.25, -1.25), C("age", 3, 0.25)], result);
    }

    [Fact]
    public void HoldsTheLastCalibrationValueAboveTheLastKnot()
    {
        var result = Tiny.Score(Vector(5, 2, 3));
        Assert.Equal(3, result.Raw);
        Assert.Equal(0.9375, result.Probability);
        Assert.Equal(Band.Critical, result.Band);
        Assert.Equal(ConformalLabel.Flag, result.Conformal);
        AssertContributions([C("speed", 5, 1.75), C("amount", 2, 0.5), C("age", 3, 0.25)], result);
    }

    [Fact]
    public void SendsAValueExactlyAtAThresholdToTheLeftChild()
    {
        // Every feature sits on a cut point (speed 1, amount 0.5, age 2): all splits go left.
        var result = Tiny.Score(Vector(1, 0.5, 2));
        Assert.Equal(-1.25, result.Raw);
        AssertContributions([C("amount", 0.5, -1.25), C("speed", 1, -0.5)], result);
    }

    [Fact]
    public void SendsAValueOneStepAboveAThresholdToTheRightChild()
    {
        var speed = Math.BitIncrement(1.0);
        var age = Math.BitIncrement(2.0);
        var result = Tiny.Score(Vector(speed, 0.25, age));
        Assert.True(speed > 1 && age > 2);
        Assert.Equal(0, result.Raw);
        AssertContributions([C("amount", 0.25, -0.5), C("age", age, 0.25), C("speed", speed, -0.25)], result);
    }

    [Theory]
    [MemberData(nameof(CalibrationCases))]
    public void MapsPOneHalfExactlyAt(string name, double[] x, double[] y, double expected)
    {
        var probability = Variant(b => b with { Calibration = new Calibration(x, y) }).Score(AtZero).Probability;
        Assert.True(probability == expected, $"{name}: {probability:R} vs {expected:R}");
    }

    [Fact]
    public void AgreesWithALinearScanInterpolationOverManyKnotsAndInputs()
    {
        double[] x = [0, 0.05, 0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 0.95, 1];
        double[] y = [0, 0.01, 0.02, 0.1, 0.1, 0.4, 0.55, 0.9, 0.95, 1];
        var model = Variant(b => b with { Calibration = new Calibration(x, y) });

        double Reference(double p)
        {
            if (p <= x[0])
            {
                return y[0];
            }

            for (var i = 1; i < x.Length; i++)
            {
                if (p <= x[i])
                {
                    return y[i - 1] + ((p - x[i - 1]) / (x[i] - x[i - 1]) * (y[i] - y[i - 1]));
                }
            }

            return y[^1];
        }

        double[] levels = [0, 0.25, 0.5, 1, 1.5, 2, 3, 5];
        var checkedCount = 0;
        foreach (var speed in levels)
        {
            foreach (var amount in levels)
            {
                foreach (var age in levels)
                {
                    var result = model.Score(Vector(speed, amount, age));
                    var p0 = 1 / (1 + Math.Exp(-result.Raw));
                    Assert.Equal(Reference(p0), result.Probability, Places);
                    checkedCount++;
                }
            }
        }

        Assert.Equal(levels.Length * levels.Length * levels.Length, checkedCount);
    }

    [Fact]
    public void IsNonDecreasingInRawBecauseTheKnotsAndTheSigmoidAre()
    {
        var scored = Grid().Select(v => Tiny.Score(v)).OrderBy(r => r.Raw).ToArray();
        for (var i = 1; i < scored.Length; i++)
        {
            Assert.True(scored[i].Probability >= scored[i - 1].Probability, $"position {i}");
        }
    }

    [Fact]
    public void StaysFiniteForRawScoresOfAboutAThousandInEitherDirection()
    {
        var model = Variant(b => b.WithTree(2, t => t with { LeafValue = [-1000, 1000] }));
        var low = model.Score(AtZero);
        var high = model.Score(Vector(2, 2, 3));
        Assert.Equal(-999.5, low.Raw);
        Assert.Equal(0.0625, low.Probability);
        Assert.Equal(1000.5, high.Raw);
        Assert.Equal(0.9375, high.Probability);
        Assert.Equal(C("amount", 1, -1000), low.Contributions[0]);
    }

    [Theory]
    [MemberData(nameof(BandCuts))]
    public void MovesUpExactlyAtACutPoint(double cut, Band atCut, Band justBelow)
    {
        Assert.Equal(atCut, Variant(b => b with { Calibration = Returning(cut) }).Score(AtZero).Band);
        Assert.Equal(justBelow, Variant(b => b with { Calibration = Returning(cut - 1e-9) }).Score(AtZero).Band);
    }

    [Fact]
    public void PutsProbabilityZeroInLow()
    {
        Assert.Equal(Band.Low, Variant(b => b with { Calibration = Returning(0) }).Score(AtZero).Band);
    }

    [Theory]
    [MemberData(nameof(ConformalCases))]
    public void LabelsTheConformalSet(string name, double p, double qhat, ConformalLabel expected)
    {
        var model = Variant(b => b with { Calibration = Returning(p), Conformal = new Conformal(0.1, qhat) });
        var label = model.Score(AtZero).Conformal;
        Assert.True(label == expected, $"{name}: {label} vs {expected}");
    }

    [Fact]
    public void MakesBiasPlusTheContributionsEqualTheRawScoreForEveryGridVector()
    {
        var bias = Bundles.Tiny().Bias;
        foreach (var features in Grid())
        {
            ExpectInvariant(bias, Tiny.Score(features), 3, JsonSerializer.Serialize(features));
        }
    }

    [Fact]
    public void ListsOnlyContributionsAtOrAboveTheCutoffSortedByMagnitudeThenName()
    {
        foreach (var features in Grid())
        {
            var contributions = Tiny.Score(features).Contributions;
            Assert.All(contributions, c => Assert.True(Math.Abs(c.Contribution) >= ScoringModel.NegligibleContribution));
            for (var i = 1; i < contributions.Count; i++)
            {
                var (before, after) = (contributions[i - 1], contributions[i]);
                var magnitude = Math.Abs(before.Contribution) - Math.Abs(after.Contribution);
                Assert.True(
                    magnitude > 0 || (magnitude == 0 && string.CompareOrdinal(before.Feature, after.Feature) < 0),
                    JsonSerializer.Serialize(features));
            }
        }
    }

    [Theory]
    [MemberData(nameof(CutoffCases))]
    public void HandlesAContributionNearTheCutoff(string name, double leaf, bool listed)
    {
        var result = WithDust(leaf).Score(new Dictionary<string, double>(AtZero) { ["dust"] = 0 });
        var baseContributions = Tiny.Score(AtZero).Contributions;
        Assert.True(result.Raw == leaf, $"{name}: raw {result.Raw:R}");
        IReadOnlyList<FeatureContribution> expected = listed ? [.. baseContributions, C("dust", 0, leaf)] : baseContributions;
        AssertContributions(expected, result);
        ExpectInvariant(Bundles.Tiny().Bias, result, 4, name);
    }

    [Fact]
    public void ReportsTheInputValueNextToEachContribution()
    {
        var values = Tiny.Score(Vector(2, 2, 3)).Contributions.ToDictionary(c => c.Feature, c => c.Value);
        Assert.Equal(new Dictionary<string, double> { ["speed"] = 2, ["amount"] = 2, ["age"] = 3 }, values);
    }

    [Fact]
    public void CountsATreeThatNeverSplitsTowardsRawButNotTowardsAnyFeature()
    {
        var model = Variant(b => b with
        {
            Trees = b.Trees.Push(new Tree([], [], [], [], [], [0.25])),
            Bias = b.Bias + 0.25,
        });
        var result = model.Score(AtZero);
        Assert.Equal(0.25, result.Raw);
        AssertContributions(Tiny.Score(AtZero).Contributions, result);
    }

    [Fact]
    public void RejectsAnUnknownFeatureNameAndNamesIt()
    {
        var error = Rejects(new Dictionary<string, double>(AtZero) { ["bogus"] = 1 });
        Names(["bogus"], error.Unknown);
        Names([], error.Missing);
        Assert.Contains("bogus", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void RejectsAMissingFeatureAndNamesIt()
    {
        var error = Rejects(new Dictionary<string, double> { ["speed"] = 1, ["amount"] = 1 });
        Names(["age"], error.Missing);
        Names([], error.Unknown);
    }

    [Fact]
    public void ReportsAMisspeltNameAsOneUnknownAndOneMissing()
    {
        var error = Rejects(new Dictionary<string, double> { ["speed"] = 1, ["amount"] = 1, ["agee"] = 1 });
        Names(["agee"], error.Unknown);
        Names(["age"], error.Missing);
    }

    [Theory]
    [MemberData(nameof(NonFiniteValues))]
    public void RejectsANonFiniteValue(double value)
    {
        var error = Rejects(new Dictionary<string, double>(AtZero) { ["amount"] = value });
        Names(["amount"], error.NonFinite);
    }

    [Fact]
    public void RejectsAnEmptyVectorListingEveryFeatureAsMissing()
    {
        Names(["speed", "amount", "age"], Rejects(new Dictionary<string, double>()).Missing);
    }

    [Fact]
    public void TreatsAProtoKeyFromJsonAsAnUnknownFeature()
    {
        var hostile = JsonSerializer.Deserialize<Dictionary<string, double>>("""{"speed":1,"amount":1,"age":1,"__proto__":1}""")
            ?? throw new InvalidDataException("null");
        Names(["__proto__"], Rejects(hostile).Unknown);
    }

    [Fact]
    public void DoesNotModifyItsInputAndLeavesNoStateBetweenCalls()
    {
        var input = Vector(2, 1, 3);
        var snapshot = new Dictionary<string, double>(input);
        var first = Tiny.Score(input);
        Tiny.Score(Vector(0.5, 0.25, 1));
        var second = Tiny.Score(input);
        SameResult(first, second);
        Assert.NotSame(first.Contributions, second.Contributions);
        Assert.Equal(snapshot, input);
    }

    [Fact]
    public void EchoesANegativeZeroAsZero()
    {
        var speed = Assert.Single(Tiny.Score(Vector(-0.0, 0.25, 1)).Contributions, c => c.Feature == "speed");
        Assert.False(double.IsNegative(speed.Value), "-0 would be written as -0 in JSON; JSON.stringify writes 0");
    }

    [Fact]
    public void RecoversAfterARejectedVector()
    {
        Assert.Throws<FeatureVectorException>(() => Tiny.Score(Vector(double.NaN, 1, 1)));
        Assert.Equal(0, Tiny.Score(AtZero).Raw);
    }

    [Fact]
    public void ExposesTheModelFeaturesAndVersion()
    {
        Assert.Equal("tiny-test-1", Tiny.Version);
        Names(["speed", "amount", "age"], Tiny.FeatureNames);
        Assert.True(Tiny.HasFeature("age"));
        Assert.False(Tiny.HasFeature("toString"));
        Assert.Equal(Bundles.Tiny().Version, Tiny.Bundle.Version);
    }

    [Fact]
    public void ScoresTheSameUnderParallelLoad()
    {
        var inputs = Grid().ToArray();
        var expected = inputs.Select(v => Tiny.Score(v)).ToArray();
        var actual = new ScoreResult[inputs.Length * 4];
        Parallel.For(0, actual.Length, i => actual[i] = Tiny.Score(inputs[i % inputs.Length]));
        for (var i = 0; i < actual.Length; i++)
        {
            SameResult(expected[i % inputs.Length], actual[i]);
        }
    }

    [Fact]
    public void KeepsBiasPlusContributionsEqualToRawOnARandomForest()
    {
        var bundle = Bundles.Synthetic(40, 5, 12, 7);
        var model = ScoringModel.Create(bundle);
        var random = new Random(12345);
        for (var n = 0; n < 200; n++)
        {
            var features = model.FeatureNames.ToDictionary(name => name, _ => random.NextDouble());
            ExpectInvariant(bundle.Bias, model.Score(features), model.FeatureNames.Count, $"vector {n}");
        }
    }

    private static Dictionary<string, double> Vector(double speed, double amount, double age) =>
        new() { ["speed"] = speed, ["amount"] = amount, ["age"] = age };

    private static FeatureContribution C(string feature, double value, double amount) => new(feature, value, amount);

    private static ScoringModel Variant(Func<ModelBundle, ModelBundle> change) => ScoringModel.Create(change(Bundles.Tiny()));

    /// <summary>Calibration that returns exactly p when raw is 0.</summary>
    private static Calibration Returning(double p) => new([0, 0.5, 1], [0, p, 1]);

    /// <summary>The tiny bundle plus a fourth feature, dust, that one extra tree turns into a contribution of exactly leaf.</summary>
    private static ScoringModel WithDust(double leaf) => Variant(b => b with
    {
        Features = b.Features.Push(Bundles.Spec("dust")),
        Trees = b.Trees.Push(new Tree([3], [0.5], [-1], [-2], [0], [leaf, 0])),
    });

    private static IEnumerable<Dictionary<string, double>> Grid()
    {
        double[] levels = [0, 0.5, 1, 2, 3, 4];
        foreach (var speed in levels)
        {
            foreach (var amount in levels)
            {
                foreach (var age in levels)
                {
                    yield return Vector(speed, amount, age);
                }
            }
        }
    }

    private static void AssertContributions(IReadOnlyList<FeatureContribution> expected, ScoreResult result) =>
        Assert.Equal(expected, result.Contributions);

    private static void Names(IEnumerable<string> expected, IEnumerable<string> actual) => Assert.Equal(expected, actual);

    private static FeatureVectorException Rejects(IReadOnlyDictionary<string, double> features) =>
        Assert.Throws<FeatureVectorException>(() => Tiny.Score(features));

    private static void SameResult(ScoreResult expected, ScoreResult actual)
    {
        Assert.Equal(expected.Raw, actual.Raw);
        Assert.Equal(expected.Probability, actual.Probability);
        Assert.Equal(expected.Band, actual.Band);
        Assert.Equal(expected.Conformal, actual.Conformal);
        Assert.Equal(expected.Contributions, actual.Contributions);
    }

    /// <summary>
    /// bias + sum(contributions) must reproduce raw, up to what the cutoff left out (less than
    /// NegligibleContribution for each feature) and a little rounding.
    /// </summary>
    private static void ExpectInvariant(double bias, ScoreResult result, int featureCount, string label)
    {
        var total = 0.0;
        foreach (var c in result.Contributions)
        {
            total += c.Contribution;
        }

        var tolerance = (featureCount * ScoringModel.NegligibleContribution) + 1e-12;
        Assert.True(Math.Abs(bias + total - result.Raw) <= tolerance, $"{label}: bias {bias:R} + {total:R} vs raw {result.Raw:R}");
    }
}
