using System.Text.Json;
using ClaimScope.Scoring;

namespace ClaimScope.Tests;

/// <summary>One golden vector written by the Python model stage next to model.json.</summary>
internal sealed record GoldenVector(
    Dictionary<string, double> Features,
    double Raw,
    double Probability,
    Band Band,
    ConformalLabel Conformal,
    List<FeatureContribution> Contributions);

internal sealed record GoldenFile(string Version, List<GoldenVector> Vectors);

/// <summary>The part of a stored case the scorer can be checked against.</summary>
internal sealed record StoredCase(string Id, Dictionary<string, double> Features, StoredRisk Risk);

/// <summary>Contributions are truncated to the top 12 by the exporter.</summary>
internal sealed record StoredRisk(
    double Raw,
    double Probability,
    Band Band,
    ConformalLabel Conformal,
    List<FeatureContribution> Contributions);

internal static class Artifacts
{
    public static string ModelPath => PathOf("model.json");

    public static string CasesPath => PathOf("cases.json");

    public static GoldenFile Golden { get; } = ReadJson<GoldenFile>(PathOf("model_golden.json"));

    public static string PathOf(string name) => Path.Combine(AppContext.BaseDirectory, "data", name);

    private static T ReadJson<T>(string path)
    {
        using var stream = File.OpenRead(path);
        return JsonSerializer.Deserialize<T>(stream, ModelJson.Options)
            ?? throw new InvalidDataException($"{path} is empty");
    }
}

/// <summary>Comparisons shared by the golden, stored-case and HTTP checks.</summary>
internal static class Parity
{
    public const double Tolerance = 1e-9;

    public static void Close(double actual, double expected, string label) =>
        Assert.True(Math.Abs(actual - expected) <= Tolerance, $"{label}: {actual:R} vs {expected:R}");

    /// <summary>Raw, probability, band and conformal label must agree with the reference.</summary>
    public static void SameHeadline(ScoreResult actual, double raw, double probability, Band band, ConformalLabel conformal, string label)
    {
        Close(actual.Raw, raw, $"{label} raw");
        Close(actual.Probability, probability, $"{label} probability");
        Assert.True(actual.Band == band, $"{label} band: {actual.Band} vs {band}");
        Assert.True(actual.Conformal == conformal, $"{label} conformal: {actual.Conformal} vs {conformal}");
    }

    /// <summary>
    /// Same features, values within tolerance, and magnitudes that never increase down the list.
    /// Two contributions closer than the tolerance (but not equal) may swap places between
    /// languages, so for each adjacent pair in the reference the order is only enforced when the
    /// pair is exactly tied (then the name decides) or clearly apart.
    /// </summary>
    public static void SameContributions(
        IReadOnlyList<FeatureContribution> actual,
        IReadOnlyList<FeatureContribution> expected,
        string label)
    {
        Assert.Equal(
            expected.Select(c => c.Feature).Order(StringComparer.Ordinal),
            actual.Select(c => c.Feature).Order(StringComparer.Ordinal));
        var reference = expected.ToDictionary(c => c.Feature, StringComparer.Ordinal);
        foreach (var c in actual)
        {
            var want = reference[c.Feature];
            Close(c.Value, want.Value, $"{label} {c.Feature} value");
            Close(c.Contribution, want.Contribution, $"{label} {c.Feature} contribution");
        }

        for (var i = 1; i < actual.Count; i++)
        {
            var drop = Math.Abs(actual[i - 1].Contribution) - Math.Abs(actual[i].Contribution);
            Assert.True(drop >= -Tolerance, $"{label} magnitude must not increase at position {i}");
        }

        var position = actual.Select((c, i) => (c.Feature, i)).ToDictionary(p => p.Feature, p => p.i, StringComparer.Ordinal);
        for (var i = 1; i < expected.Count; i++)
        {
            var gap = Math.Abs(expected[i - 1].Contribution) - Math.Abs(expected[i].Contribution);
            var ambiguous = gap != 0 && Math.Abs(gap) <= Tolerance;
            if (!ambiguous)
            {
                Assert.True(
                    position[expected[i - 1].Feature] < position[expected[i].Feature],
                    $"{label} {expected[i - 1].Feature} must come before {expected[i].Feature}");
            }
        }
    }

    /// <summary>Every stored contribution must appear in the full list with the same numbers.</summary>
    public static void ContainsStored(ScoreResult actual, IReadOnlyList<FeatureContribution> stored, string label)
    {
        var byFeature = actual.Contributions.ToDictionary(c => c.Feature, StringComparer.Ordinal);
        foreach (var want in stored)
        {
            Assert.True(byFeature.ContainsKey(want.Feature), $"{label}: {want.Feature} is missing from the contributions");
            var got = byFeature[want.Feature];
            Close(got.Value, want.Value, $"{label} {want.Feature} value");
            Close(got.Contribution, want.Contribution, $"{label} {want.Feature} contribution");
        }
    }
}
