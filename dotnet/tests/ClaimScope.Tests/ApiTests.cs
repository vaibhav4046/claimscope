using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using ClaimScope.Scoring;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace ClaimScope.Tests;

public sealed class ApiFactory : WebApplicationFactory<Program>
{
    /// <summary>
    /// An in-memory source is added after appsettings.json, so it wins over that file's relative
    /// path. UseSetting would not: host settings come first and appsettings.json overrides them.
    /// </summary>
    public static void UseModel(IWebHostBuilder builder, string path) =>
        builder.ConfigureAppConfiguration(
            (_, config) => config.AddInMemoryCollection(new Dictionary<string, string?> { ["ClaimScope:ModelPath"] = path }));

    protected override void ConfigureWebHost(IWebHostBuilder builder) => UseModel(builder, Artifacts.ModelPath);
}

public sealed class ApiTests(ApiFactory factory) : IClassFixture<ApiFactory>, IDisposable
{
    private readonly HttpClient client = factory.CreateClient();

    public static TheoryData<string> MalformedBodies => new()
    {
        "",
        "{",
        "null",
        "[]",
        "{}",
        """{"features":null}""",
        """{"features":[]}""",
        """{"feature":{}}""",
    };

    /// <summary>Each replaces one real feature's number, so the only thing wrong with the body is that value.</summary>
    public static TheoryData<string> NotANumber => new()
    {
        "\"1\"",
        "null",
        "true",
        "[1]",
        "{}",
    };

    public void Dispose() => client.Dispose();

    [Fact]
    public async Task ReportsHealthWithTheModelVersion()
    {
        var response = await client.GetAsync("/health");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal("ok", json.RootElement.GetProperty("status").GetString());
        Assert.Equal(Artifacts.Golden.Version, json.RootElement.GetProperty("modelVersion").GetString());
    }

    [Fact]
    public async Task DescribesTheModel()
    {
        var model = ScoringModel.Load(Artifacts.ModelPath);
        var response = await client.GetAsync("/v1/model");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = json.RootElement;
        Assert.Equal(model.Version, root.GetProperty("version").GetString());

        // The TypeScript contract wants the same UTC string the bundle was written with.
        using var bundle = JsonDocument.Parse(await File.ReadAllTextAsync(Artifacts.ModelPath));
        Assert.Equal(bundle.RootElement.GetProperty("trainedAt").GetString(), root.GetProperty("trainedAt").GetString());
        Assert.Equal(model.Bundle.Trees.Count, root.GetProperty("treeCount").GetInt32());
        Assert.Equal(model.FeatureNames.Count, root.GetProperty("features").GetArrayLength());
        Assert.Equal(model.Bundle.Conformal.Qhat, root.GetProperty("conformal").GetProperty("qhat").GetDouble());
        Assert.Equal(model.Bundle.Bands.High, root.GetProperty("bands").GetProperty("high").GetDouble());
        Assert.False(root.TryGetProperty("trees", out _), "the trees are not part of the description");
    }

    [Fact]
    public async Task ScoresEveryGoldenVectorLikeTheReference()
    {
        foreach (var (vector, i) in Artifacts.Golden.Vectors.Select((v, i) => (v, i)))
        {
            var response = await Post(Body(vector.Features));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var result = await response.Content.ReadFromJsonAsync<ScoreResult>(ModelJson.Options)
                ?? throw new InvalidDataException("empty response");
            var label = $"vector {i}";
            Parity.SameHeadline(result, vector.Raw, vector.Probability, vector.Band, vector.Conformal, label);
            Parity.SameContributions(result.Contributions, vector.Contributions, label);
        }
    }

    [Fact]
    public async Task WritesTheSameWireFormatAsTheTypeScriptApi()
    {
        var vector = Artifacts.Golden.Vectors[0];
        var response = await Post(Body(vector.Features));
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = json.RootElement;
        Assert.Equal(["raw", "probability", "band", "conformal", "contributions"], root.EnumerateObject().Select(p => p.Name));
        Assert.Equal(vector.Band.ToString().ToLowerInvariant(), root.GetProperty("band").GetString());
        Assert.Equal(vector.Conformal.ToString().ToLowerInvariant(), root.GetProperty("conformal").GetString());
        var first = root.GetProperty("contributions")[0];
        Assert.Equal(["feature", "value", "contribution"], first.EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public async Task NamesAMissingFeature()
    {
        var features = new Dictionary<string, double>(Artifacts.Golden.Vectors[0].Features);
        var removed = features.Keys.First();
        features.Remove(removed);
        var problem = await ExpectProblem(await Post(Body(features)));
        Assert.Equal([removed], Names(problem, "missing"));
        Assert.Empty(Names(problem, "unknown"));
        Assert.Equal("0 unknown, 1 missing and 0 non-finite features", problem.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task NamesAFeatureWhoseValueOverflowsADouble()
    {
        var name = Artifacts.Golden.Vectors[0].Features.Keys.First();
        var problem = await ExpectProblem(await Post(BodyWith(name, "1e999")));
        Assert.Equal([name], Names(problem, "nonFinite"));
    }

    [Theory]
    [MemberData(nameof(NotANumber))]
    public async Task RejectsAFeatureValueThatIsNotAJsonNumber(string raw)
    {
        var name = Artifacts.Golden.Vectors[0].Features.Keys.First();
        var response = await Post(BodyWith(name, raw));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task RejectsAFeatureNameThatAppearsTwice()
    {
        var vector = Artifacts.Golden.Vectors[0].Features;
        var name = vector.Keys.First();
        var body = BodyWith(name, "1").Replace("{\"features\":{", $"{{\"features\":{{{JsonSerializer.Serialize(name)}:2,", StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(body)).StatusCode);
    }

    [Theory]
    [InlineData("FEATURES")]
    [InlineData("Features")]
    public async Task ReadsPropertyNamesCaseSensitively(string property)
    {
        var features = JsonSerializer.Serialize(Artifacts.Golden.Vectors[0].Features);
        var response = await Post($$"""{"{{property}}":{{features}}}""");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task RefusesACharsetThatIsNotUtf8WithoutAServerError()
    {
        foreach (var charset in new[] { "bogus", "utf-7", "ibm037", "utf-16" })
        {
            using var content = new StringContent(Body(Artifacts.Golden.Vectors[0].Features), Encoding.UTF8);
            content.Headers.ContentType = System.Net.Http.Headers.MediaTypeHeaderValue.Parse($"application/json; charset={charset}");
            var response = await client.PostAsync("/v1/score", content);
            Assert.True(response.StatusCode == HttpStatusCode.UnsupportedMediaType, $"{charset}: {(int)response.StatusCode}");
        }
    }

    [Fact]
    public async Task ShowsOnlyTheFirstFewHostileNamesAndCutsEachOne()
    {
        // 3,000 unknown names (about 48 KB, under the body limit), one very long and ending in a character outside the BMP.
        var unknown = Enumerable.Range(0, 3000).Select(i => $"extra{i:D5}").ToList();
        var long63 = new string('a', 63) + "\U0001F600\U0001F600";
        unknown.Add(long63);
        var features = new Dictionary<string, double>(Artifacts.Golden.Vectors[0].Features);
        foreach (var name in unknown)
        {
            features[name] = 1;
        }

        var response = await Post(Body(features));
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(text.Length < 4096, $"the problem body is {text.Length} characters");
        using var json = JsonDocument.Parse(text);
        Assert.Equal(20, json.RootElement.GetProperty("unknown").GetArrayLength());
        Assert.Equal("3001 unknown, 0 missing and 0 non-finite features", json.RootElement.GetProperty("detail").GetString());

        var onlyLong = new Dictionary<string, double>(Artifacts.Golden.Vectors[0].Features) { [long63] = 1 };
        var problem = await ExpectProblem(await Post(Body(onlyLong)));
        Assert.Equal([new string('a', 63) + "..."], Names(problem, "unknown"));
    }

    [Fact]
    public async Task NamesAnUnknownFeature()
    {
        var features = new Dictionary<string, double>(Artifacts.Golden.Vectors[0].Features) { ["bogus"] = 1 };
        var problem = await ExpectProblem(await Post(Body(features)));
        Assert.Equal(["bogus"], Names(problem, "unknown"));
        Assert.Empty(Names(problem, "missing"));
    }

    [Theory]
    [MemberData(nameof(MalformedBodies))]
    public async Task RejectsABodyThatIsNotAFeatureVector(string body)
    {
        var response = await Post(body);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task RejectsABodyWithAnExtraProperty()
    {
        var features = JsonSerializer.Serialize(Artifacts.Golden.Vectors[0].Features);
        var response = await Post($$"""{"features":{{features}},"extra":1}""");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task RejectsAMediaTypeThatIsNotJson()
    {
        using var content = new StringContent(Body(Artifacts.Golden.Vectors[0].Features), Encoding.UTF8, "text/plain");
        var response = await client.PostAsync("/v1/score", content);
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, response.StatusCode);
    }

    [Fact]
    public async Task AnswersUnknownRoutesAndWrongMethodsWithTheRightStatus()
    {
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/nope")).StatusCode);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, (await client.PostAsync("/health", content: null)).StatusCode);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, (await client.GetAsync("/v1/score")).StatusCode);
    }

    [Fact]
    public async Task SendsHardeningHeadersOnEveryResponse()
    {
        var paths = new[] { "/health", "/v1/model", "/nope" };
        foreach (var path in paths)
        {
            var response = await client.GetAsync(path);
            Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
            Assert.Equal("no-store", Assert.Single(response.Headers.GetValues("Cache-Control")));
        }

        var scored = await Post(Body(Artifacts.Golden.Vectors[0].Features));
        Assert.Equal("no-store", Assert.Single(scored.Headers.GetValues("Cache-Control")));
    }

    [Fact]
    public void RefusesToStartWithoutAModel()
    {
        using var broken = new WebApplicationFactory<Program>().WithWebHostBuilder(
            builder => ApiFactory.UseModel(builder, Artifacts.PathOf("absent.json")));
        var error = Assert.ThrowsAny<Exception>(() => broken.CreateClient());
        Assert.Contains("absent.json", error.ToString(), StringComparison.Ordinal);
    }

    private static string Body(Dictionary<string, double> features) => JsonSerializer.Serialize(new { features });

    /// <summary>The first golden vector with one feature's value replaced by raw JSON text.</summary>
    private static string BodyWith(string name, string raw)
    {
        var members = Artifacts.Golden.Vectors[0].Features.Select(
            pair => $"{JsonSerializer.Serialize(pair.Key)}:{(pair.Key == name ? raw : pair.Value.ToString("R", CultureInfo.InvariantCulture))}");
        return "{\"features\":{" + string.Join(',', members) + "}}";
    }

    private static string[] Names(JsonElement problem, string property) =>
        [.. problem.GetProperty(property).EnumerateArray().Select(e => e.GetString() ?? string.Empty)];

    private async Task<HttpResponseMessage> Post(string json)
    {
        using var content = new StringContent(json, Encoding.UTF8, "application/json");
        return await client.PostAsync("/v1/score", content);
    }

    private static async Task<JsonElement> ExpectProblem(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.Clone();
    }
}
