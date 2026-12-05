namespace ClaimScope.Scoring;

/// <summary>A model bundle that cannot be read, or that would loop, read out of bounds or mis-score.</summary>
public sealed class ModelBundleException : Exception
{
    public ModelBundleException()
    {
    }

    public ModelBundleException(string message)
        : base(message)
    {
    }

    public ModelBundleException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}

/// <summary>A feature vector that does not match the model's feature list exactly.</summary>
public sealed class FeatureVectorException : Exception
{
    public FeatureVectorException()
        : this([], [], [])
    {
    }

    public FeatureVectorException(string message)
        : base(message)
    {
        Unknown = [];
        Missing = [];
        NonFinite = [];
    }

    public FeatureVectorException(string message, Exception innerException)
        : base(message, innerException)
    {
        Unknown = [];
        Missing = [];
        NonFinite = [];
    }

    public FeatureVectorException(
        IReadOnlyList<string> unknown,
        IReadOnlyList<string> missing,
        IReadOnlyList<string> nonFinite)
        : base(Describe(unknown, missing, nonFinite))
    {
        Unknown = unknown;
        Missing = missing;
        NonFinite = nonFinite;
    }

    /// <summary>Names in the vector that the model does not have.</summary>
    public IReadOnlyList<string> Unknown { get; }

    /// <summary>Model features the vector leaves out, in model order.</summary>
    public IReadOnlyList<string> Missing { get; }

    /// <summary>Model features whose value is NaN or infinite, in model order.</summary>
    public IReadOnlyList<string> NonFinite { get; }

    private static string Describe(IReadOnlyList<string> unknown, IReadOnlyList<string> missing, IReadOnlyList<string> nonFinite)
    {
        (string Label, IReadOnlyList<string> Names)[] parts =
        [
            ("unknown", unknown),
            ("missing", missing),
            ("not a finite number", nonFinite),
        ];
        var detail = string.Join("; ", parts.Where(p => p.Names.Count > 0).Select(p => $"{p.Label}: {string.Join(", ", p.Names)}"));
        return detail.Length > 0 ? $"invalid feature vector ({detail})" : "invalid feature vector";
    }
}
