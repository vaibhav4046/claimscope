using System.Text.Json;
using ClaimScope.Scoring;

namespace ClaimScope.Tests;

/// <summary>
/// Parity with the Python reference (pipeline/src/claimscope/models) and the TypeScript scorer.
/// web/data/model.json and the golden vectors are written together by the model stage. Raw scores,
/// probabilities and contributions must agree to 1e-9; bands and conformal labels must match
/// exactly. These are the same files and the same tolerance as web/tests/model_parity.test.ts.
/// </summary>
public sealed class GoldenParityTests
{
    private static readonly ScoringModel Model = ScoringModel.Load(Artifacts.ModelPath);

    public static TheoryData<int> VectorIndexes()
    {
        var indexes = new TheoryData<int>();
        for (var i = 0; i < Artifacts.Golden.Vectors.Count; i++)
        {
            indexes.Add(i);
        }

        return indexes;
    }

    [Fact]
    public void GoldenVectorsComeFromThisModel()
    {
        Assert.Equal(Artifacts.Golden.Version, Model.Version);

        // Fewer vectors than this would not exercise the trees, so a near-empty golden file is an error.
        Assert.True(Artifacts.Golden.Vectors.Count >= 20);
    }

    [Fact]
    public void GoldenVectorsExerciseEveryBandAndEveryConformalLabel()
    {
        Assert.Equal(Enum.GetValues<Band>().Length, Artifacts.Golden.Vectors.Select(v => v.Band).Distinct().Count());
        Assert.Equal(Enum.GetValues<ConformalLabel>().Length, Artifacts.Golden.Vectors.Select(v => v.Conformal).Distinct().Count());
    }

    [Fact]
    public void GoldenContributionsAddUpToTheRawScoreWithTheBias()
    {
        foreach (var (vector, i) in Artifacts.Golden.Vectors.Select((v, i) => (v, i)))
        {
            var total = 0.0;
            foreach (var c in vector.Contributions)
            {
                total += c.Contribution;
            }

            Parity.Close(Model.Bundle.Bias + total, vector.Raw, $"vector {i} bias plus contributions");
        }
    }

    [Theory]
    [MemberData(nameof(VectorIndexes))]
    public void ScoresAVectorLikeTheReference(int index)
    {
        var vector = Artifacts.Golden.Vectors[index];
        var label = $"vector {index}";
        var result = Model.Score(vector.Features);
        Parity.SameHeadline(result, vector.Raw, vector.Probability, vector.Band, vector.Conformal, label);
        Parity.SameContributions(result.Contributions, vector.Contributions, label);
    }
}

/// <summary>Every case the web app ships carries the risk the Python pipeline stored for it.</summary>
public sealed class StoredCaseParityTests
{
    [Fact]
    public async Task ReproducesTheStoredRiskOfEveryCase()
    {
        var model = ScoringModel.Load(Artifacts.ModelPath);
        var counted = 0;
        await using var stream = File.OpenRead(Artifacts.CasesPath);
        await foreach (var stored in JsonSerializer.DeserializeAsyncEnumerable<StoredCase>(stream, ModelJson.Options))
        {
            var c = stored ?? throw new InvalidDataException("a case in cases.json is null");
            var result = model.Score(c.Features);
            Parity.SameHeadline(result, c.Risk.Raw, c.Risk.Probability, c.Risk.Band, c.Risk.Conformal, c.Id);
            Parity.ContainsStored(result, c.Risk.Contributions, c.Id);
            counted++;
        }

        Assert.True(counted > 100, $"only {counted} cases were read");
    }
}
