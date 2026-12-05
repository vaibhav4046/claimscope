using System.Text.Json.Serialization;

namespace ClaimScope.Scoring;

[JsonConverter(typeof(JsonStringEnumConverter<FeatureKind>))]
public enum FeatureKind
{
    [JsonStringEnumMemberName("numeric")]
    Numeric,
    [JsonStringEnumMemberName("binary")]
    Binary,
    [JsonStringEnumMemberName("count")]
    Count,
    [JsonStringEnumMemberName("ratio")]
    Ratio,
}

/// <summary>Risk band of a calibrated fraud probability.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<Band>))]
public enum Band
{
    [JsonStringEnumMemberName("low")]
    Low,
    [JsonStringEnumMemberName("medium")]
    Medium,
    [JsonStringEnumMemberName("high")]
    High,
    [JsonStringEnumMemberName("critical")]
    Critical,
}

/// <summary>Outcome of the split conformal set: only fraud, only honest, or both or neither.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<ConformalLabel>))]
public enum ConformalLabel
{
    [JsonStringEnumMemberName("flag")]
    Flag,
    [JsonStringEnumMemberName("clear")]
    Clear,
    [JsonStringEnumMemberName("uncertain")]
    Uncertain,
}

public sealed record FeatureSpec(string Name, string Description, FeatureKind Kind);

/// <summary>
/// A gradient-boosted tree in flat arrays. Traversal starts at internal node 0 and goes left when
/// the feature at SplitFeature[i] is at most Threshold[i], otherwise right. A child value of zero or
/// more is an internal node index; a negative child value is a leaf, with leaf index ~child.
/// InternalValue is the mean raw output of the training rows reaching each internal node, which is
/// what the path attribution needs. A tree with no splits is a single constant leaf.
/// </summary>
public sealed record Tree(
    IReadOnlyList<int> SplitFeature,
    IReadOnlyList<double> Threshold,
    IReadOnlyList<int> LeftChild,
    IReadOnlyList<int> RightChild,
    IReadOnlyList<double> InternalValue,
    IReadOnlyList<double> LeafValue);

/// <summary>Piecewise-linear isotonic map from sigmoid(raw) to calibrated probability. X ascends.</summary>
public sealed record Calibration(IReadOnlyList<double> X, IReadOnlyList<double> Y);

/// <summary>Calibrated-probability cut points for the bands.</summary>
public sealed record Bands(double Medium, double High, double Critical);

/// <summary>
/// Split conformal prediction on the calibrated probability p. Qhat is the (1 - Alpha) quantile of
/// the nonconformity (1 - p of the true class) on the held-out calibration split.
/// </summary>
public sealed record Conformal(double Alpha, double Qhat);

/// <summary>The exported model: what web/data/model.json holds and the TypeScript scorer reads.</summary>
public sealed record ModelBundle(
    string Version,
    DateTimeOffset TrainedAt,
    IReadOnlyList<FeatureSpec> Features,
    IReadOnlyList<Tree> Trees,
    double Bias,
    Calibration Calibration,
    Bands Bands,
    Conformal Conformal);

/// <summary>Change in the raw (log-odds) score attributed to one feature along the decision paths.</summary>
public sealed record FeatureContribution(string Feature, double Value, double Contribution);

/// <summary>Contributions are sorted by absolute size, largest first, ties by feature name.</summary>
public sealed record ScoreResult(
    double Raw,
    double Probability,
    Band Band,
    ConformalLabel Conformal,
    IReadOnlyList<FeatureContribution> Contributions);
