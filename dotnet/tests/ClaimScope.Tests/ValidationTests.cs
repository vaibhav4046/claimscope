using System.Text.Json;
using System.Text.Json.Nodes;
using ClaimScope.Scoring;

namespace ClaimScope.Tests;

public sealed class ValidationTests
{
    private static readonly Dictionary<string, (Func<ModelBundle, ModelBundle> Mutate, string Message)> Defects = new()
    {
        ["threshold shorter than splitFeature"] = (
            b => b.WithTree(0, t => t with { Threshold = t.Threshold.Pop() }),
            "tree 0: threshold has 1 entries but splitFeature has 2"),
        ["leftChild longer than splitFeature"] = (
            b => b.WithTree(0, t => t with { LeftChild = t.LeftChild.Push(-1) }),
            "tree 0: leftChild has 3 entries but splitFeature has 2"),
        ["rightChild shorter than splitFeature"] = (
            b => b.WithTree(1, t => t with { RightChild = t.RightChild.Pop() }),
            "tree 1: rightChild has 1 entries but splitFeature has 2"),
        ["internalValue longer than splitFeature"] = (
            b => b.WithTree(2, t => t with { InternalValue = t.InternalValue.Push(0) }),
            "tree 2: internalValue has 2 entries but splitFeature has 1"),
        ["too few leaves"] = (
            b => b.WithTree(0, t => t with { LeafValue = t.LeafValue.Pop() }),
            "tree 0: 2 internal nodes need 3 leaves but leafValue has 2"),
        ["split feature past the last feature"] = (
            b => b.WithTree(0, t => t with { SplitFeature = t.SplitFeature.Set(1, 3) }),
            "tree 0: node 1 splits on feature 3, outside 0..2"),
        ["negative split feature"] = (
            b => b.WithTree(1, t => t with { SplitFeature = t.SplitFeature.Set(0, -1) }),
            "tree 1: node 0 splits on feature -1"),
        ["internal child past the last node"] = (
            b => b.WithTree(0, t => t with { LeftChild = t.LeftChild.Set(0, 2) }),
            "tree 0: node 0 points at internal node 2 of 2"),
        ["leaf child past the last leaf"] = (
            b => b.WithTree(0, t => t with { RightChild = t.RightChild.Set(0, -4) }),
            "tree 0: node 0 points at leaf 3 of 3"),
        ["child pointing back at the root"] = (
            b => b.WithTree(0, t => t with { LeftChild = t.LeftChild.Set(1, 0) }),
            "internal node 0 is reached twice"),
        ["node that is its own child"] = (
            b => b.WithTree(0, t => t with { LeftChild = t.LeftChild.Set(1, 1) }),
            "internal node 1 is reached twice"),
        ["subtree with two parents"] = (
            b => b.WithTree(1, t => t with { LeftChild = t.LeftChild.Set(0, 1) }),
            "internal node 1 is reached twice"),
        ["leaf with two parents"] = (
            b => b.WithTree(0, t => t with { RightChild = t.RightChild.Set(1, -1) }),
            "leaf 0 is reached twice"),
        ["node no path reaches"] = (
            b => b.WithTree(0, t => t with { LeftChild = t.LeftChild.Set(0, -1) }),
            "1 internal nodes and 1 leaves cannot be reached from node 0"),
        ["duplicate feature name"] = (
            b => b with { Features = b.Features.Set(2, Bundles.Spec("speed")) },
            "duplicate feature name \"speed\""),
        ["bias that is not the sum of root values"] = (
            b => b with { Bias = 0.6 },
            "bias is 0.6 but the tree root values sum to 0.5"),
        ["calibration y shorter than x"] = (
            b => b with { Calibration = b.Calibration with { Y = b.Calibration.Y.Pop() } },
            "x has 3 knots but y has 2"),
        ["calibration x with a repeated knot"] = (
            b => b with { Calibration = b.Calibration with { X = b.Calibration.X.Set(1, 0.125) } },
            "x must strictly ascend"),
        ["calibration x in descending order"] = (
            b => b with { Calibration = b.Calibration with { X = [.. b.Calibration.X.Reverse()] } },
            "x must strictly ascend"),
        ["calibration y that decreases"] = (
            b => b with { Calibration = b.Calibration with { Y = b.Calibration.Y.Set(1, 0.03) } },
            "y must not decrease"),
        ["bands out of order"] = (
            b => b with { Bands = b.Bands with { Medium = 0.6 } },
            "cut points must strictly ascend but medium is 0.6"),
        ["two bands with the same cut point"] = (
            b => b with { Bands = b.Bands with { High = 0.8 } },
            "cut points must strictly ascend"),

        // Checks the TypeScript scorer gets from its zod schema.
        ["no features"] = (
            b => b with { Features = [] },
            "at least one feature"),
        ["no trees"] = (
            b => b with { Trees = [] },
            "at least one tree"),
        ["a single calibration knot"] = (
            b => b with { Calibration = new Calibration([0.5], [0.5]) },
            "at least 2 knots"),
        ["a non-finite threshold"] = (
            b => b.WithTree(0, t => t with { Threshold = t.Threshold.Set(0, double.PositiveInfinity) }),
            "tree 0: threshold has a value that is not a finite number"),
        ["a non-finite leaf value"] = (
            b => b.WithTree(1, t => t with { LeafValue = t.LeafValue.Set(0, double.NaN) }),
            "tree 1: leafValue has a value that is not a finite number"),
        ["a non-finite bias"] = (
            b => b with { Bias = double.NaN },
            "bias is not a finite number"),
        ["a calibration value above 1"] = (
            b => b with { Calibration = b.Calibration with { Y = b.Calibration.Y.Set(2, 1.5) } },
            "calibration: y must lie in [0, 1]"),
        ["a calibration knot below 0"] = (
            b => b with { Calibration = b.Calibration with { X = b.Calibration.X.Set(0, -0.5) } },
            "calibration: x must lie in [0, 1]"),
        ["a band cut point above 1"] = (
            b => b with { Bands = b.Bands with { Critical = 1.5 } },
            "bands: critical must lie in [0, 1]"),
        ["a negative conformal quantile"] = (
            b => b with { Conformal = b.Conformal with { Qhat = -0.1 } },
            "conformal: qhat must lie in [0, 1]"),
        ["a conformal alpha above 1"] = (
            b => b with { Conformal = b.Conformal with { Alpha = 1.1 } },
            "conformal: alpha must lie in [0, 1]"),

        // The JSON reader lets a null through as a list element.
        ["a null feature entry"] = (
            b => b with { Features = [.. b.Features, null!] },
            "a feature entry is null"),
        ["a null tree entry"] = (
            b => b with { Trees = [.. b.Trees, null!] },
            "a tree entry is null"),

        // Each root is finite and so is the bias, but the sum overflows.
        ["root values that overflow when summed"] = (
            b => b with
            {
                Trees = [new Tree([], [], [], [], [], [1e308]), new Tree([], [], [], [], [], [1e308])],
                Bias = double.MaxValue,
            },
            "too large to score with"),
    };

    public static TheoryData<string> DefectNames()
    {
        var names = new TheoryData<string>();
        foreach (var name in Defects.Keys)
        {
            names.Add(name);
        }

        return names;
    }

    [Fact]
    public void AcceptsTheUnmodifiedTinyBundle()
    {
        Assert.Null(Record.Exception(() => ScoringModel.Create(Bundles.Tiny())));
    }

    [Fact]
    public void AcceptsATreeThatNeverSplits()
    {
        var bundle = Bundles.Tiny() with { Trees = [new Tree([], [], [], [], [], [0.5])], Bias = 0.5 };
        Assert.Equal(0.5, ScoringModel.Create(bundle).Score(new Dictionary<string, double> { ["speed"] = 0, ["amount"] = 0, ["age"] = 0 }).Raw);
    }

    [Fact]
    public void RefusesANullBundle()
    {
        Assert.Throws<ArgumentNullException>(() => ScoringModel.Create(null!));
    }

    [Theory]
    [MemberData(nameof(DefectNames))]
    public void RejectsADefectiveBundle(string name)
    {
        var (mutate, message) = Defects[name];
        var error = Assert.Throws<ModelBundleException>(() => ScoringModel.Create(mutate(Bundles.Tiny())));
        Assert.Contains(message, error.Message, StringComparison.Ordinal);
    }
}

public sealed class LoadTests : IDisposable
{
    private readonly DirectoryInfo scratch = Directory.CreateTempSubdirectory("claimscope-model-");

    public void Dispose() => scratch.Delete(recursive: true);

    [Fact]
    public void LoadsValidatesAndCompilesTheRealModel()
    {
        var model = ScoringModel.Load(Artifacts.ModelPath);
        Assert.Equal(Artifacts.Golden.Version, model.Version);
        Assert.Equal(Artifacts.Golden.Vectors[0].Features.Count, model.FeatureNames.Count);
    }

    [Fact]
    public void NamesThePathAndTheFixWhenTheFileIsMissing()
    {
        var path = Path.Combine(scratch.FullName, "absent.json");
        var error = Assert.Throws<ModelBundleException>(() => ScoringModel.Load(path));
        Assert.Contains("cannot read the model bundle at", error.Message, StringComparison.Ordinal);
        Assert.Contains("absent.json", error.Message, StringComparison.Ordinal);
        Assert.Contains("uv run python -m claimscope.models", error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("{not json")]
    [InlineData("")]
    public void RejectsTextThatIsNotJson(string text)
    {
        var error = Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write(text)));
        Assert.Contains("cannot read the model bundle", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void RejectsJsonNull()
    {
        var error = Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write("null")));
        Assert.Contains("empty", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void RoundTripsABundleThroughItsWireFormat()
    {
        var text = Serialize(Bundles.Tiny());
        Assert.Contains("\"kind\":\"numeric\"", text, StringComparison.Ordinal);
        Assert.Contains("\"splitFeature\":[0,1]", text, StringComparison.Ordinal);
        Assert.Equal("tiny-test-1", ScoringModel.Load(Write(text)).Version);
    }

    [Fact]
    public void RejectsABundleWithAMissingFieldAndSaysWhich()
    {
        var node = JsonNode.Parse(Serialize(Bundles.Tiny()))!.AsObject();
        node.Remove("bias");
        var error = Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write(node.ToJsonString())));
        Assert.Contains("bias", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void RejectsANumberWrittenAsAString()
    {
        var text = Serialize(Bundles.Tiny()).Replace("\"bias\":0.5", "\"bias\":\"0.5\"", StringComparison.Ordinal);
        Assert.Contains("\"bias\":\"0.5\"", text, StringComparison.Ordinal);
        Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write(text)));
    }

    [Fact]
    public void RejectsAFeatureKindItDoesNotKnow()
    {
        var text = Serialize(Bundles.Tiny()).Replace("\"kind\":\"numeric\"", "\"kind\":\"text\"", StringComparison.Ordinal);
        Assert.Contains("\"kind\":\"text\"", text, StringComparison.Ordinal);
        Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write(text)));
    }

    [Theory]
    [InlineData("99")]
    [InlineData("1")]
    [InlineData("\"1\"")]
    [InlineData("\"numeric,binary\"")]
    [InlineData("\" numeric\"")]
    [InlineData("\"Numeric\"")]
    [InlineData("null")]
    public void RejectsAFeatureKindWrittenAsANumberOrAList(string kind)
    {
        var text = Serialize(Bundles.Tiny()).Replace("\"kind\":\"numeric\"", $"\"kind\":{kind}", StringComparison.Ordinal);
        Assert.Contains($"\"kind\":{kind}", text, StringComparison.Ordinal);
        Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write(text)));
    }

    [Fact]
    public void WritesTheTimestampInUtcWithAZ()
    {
        Assert.Contains("\"trainedAt\":\"2026-01-01T00:00:00Z\"", Serialize(Bundles.Tiny()), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("2026-01-01T00:00:00")]
    [InlineData("2026-01-01")]
    [InlineData("2026-01-01T01:00:00+01:00")]
    [InlineData("Z")]
    [InlineData("")]
    public void RejectsATimestampThatDoesNotEndInZ(string value)
    {
        var node = JsonNode.Parse(Serialize(Bundles.Tiny()))!.AsObject();
        node["trainedAt"] = value;
        Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write(node.ToJsonString())));
    }

    [Fact]
    public void RejectsATimestampWrittenAsANumber()
    {
        var node = JsonNode.Parse(Serialize(Bundles.Tiny()))!.AsObject();
        node["trainedAt"] = 20260101;
        Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write(node.ToJsonString())));
    }

    [Theory]
    [InlineData("features", "a feature entry is null")]
    [InlineData("trees", "a tree entry is null")]
    public void RejectsANullListEntryReadFromDisk(string list, string message)
    {
        var node = JsonNode.Parse(Serialize(Bundles.Tiny()))!.AsObject();
        node[list]!.AsArray().Add(null);
        var error = Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write(node.ToJsonString())));
        Assert.Contains(message, error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void RejectsAThresholdWrittenAsANumberTooLargeForADouble()
    {
        var text = Serialize(Bundles.Tiny()).Replace("\"threshold\":[1,0.5]", "\"threshold\":[1e999,0.5]", StringComparison.Ordinal);
        Assert.Contains("1e999", text, StringComparison.Ordinal);
        Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write(text)));
    }

    [Fact]
    public void RejectsAStructurallyBrokenBundleReadFromDiskWithoutHangingOnACycle()
    {
        var cyclic = Bundles.Tiny().WithTree(0, t => t with { LeftChild = t.LeftChild.Set(1, 0) });
        var error = Assert.Throws<ModelBundleException>(() => ScoringModel.Load(Write(Serialize(cyclic))));
        Assert.Contains("internal node 0 is reached twice", error.Message, StringComparison.Ordinal);
    }

    private static string Serialize(ModelBundle bundle) => JsonSerializer.Serialize(bundle, ModelJson.Options);

    private string Write(string text)
    {
        var path = Path.Combine(scratch.FullName, $"{Guid.NewGuid():N}.json");
        File.WriteAllText(path, text);
        return path;
    }
}
