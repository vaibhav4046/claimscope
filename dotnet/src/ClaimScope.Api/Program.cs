using System.Text.Json.Serialization;
using ClaimScope.Scoring;
using Microsoft.Net.Http.Headers;

// A small scoring service around the same model the web app ships. It scores a full feature vector
// and nothing else: no storage, no authentication, no rate limiting. Run it behind a gateway.
const int MaxBodyBytes = 64 * 1024;
const int MaxNamesShown = 20;
const int MaxNameLength = 64;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(kestrel =>
{
    kestrel.AddServerHeader = false;
    kestrel.Limits.MaxRequestBodySize = MaxBodyBytes;
});
builder.Services.ConfigureHttpJsonOptions(json =>
{
    // A number must be a JSON number, a name must match in case, a body may not carry properties
    // the contract lacks or repeat a feature, and a required property cannot be missing or null.
    // Any breach is a 400, never a half-read request.
    json.SerializerOptions.PropertyNameCaseInsensitive = false;
    json.SerializerOptions.Converters.Add(new UniqueKeyFeatures());
    json.SerializerOptions.NumberHandling = JsonNumberHandling.Strict;
    json.SerializerOptions.UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow;
    json.SerializerOptions.RespectNullableAnnotations = true;
    json.SerializerOptions.RespectRequiredConstructorParameters = true;
});

// Minimal APIs throw on a bad body in Development and answer 400 elsewhere. Throwing would reach
// the exception handler and become a 500, so answer 400 in every environment.
builder.Services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = false);
builder.Services.AddProblemDetails();
builder.Services.AddSingleton(services => ScoringModel.Load(ModelPath(services)));

// The model is built at host start, so a missing or broken bundle stops the service instead of
// failing the first request.
builder.Services.AddHostedService<ModelStartup>();

var app = builder.Build();

app.Use((context, next) =>
{
    context.Response.OnStarting(
        static state =>
        {
            var response = (HttpResponse)state;
            response.Headers.XContentTypeOptions = "nosniff";
            response.Headers.CacheControl = "no-store";
            return Task.CompletedTask;
        },
        context.Response);
    return next(context);
});
app.UseExceptionHandler();
app.UseStatusCodePages();
app.Use((context, next) =>
{
    // The JSON binder throws on a charset .NET does not know, which would be a 500 and a logged
    // stack trace for every such request. JSON is UTF-8, so any other charset is refused as 415.
    if (MediaTypeHeaderValue.TryParse(context.Request.ContentType, out var type)
        && type.Charset.HasValue
        && !type.Charset.Equals("utf-8", StringComparison.OrdinalIgnoreCase))
    {
        context.Response.StatusCode = StatusCodes.Status415UnsupportedMediaType;
        return Task.CompletedTask;
    }

    return next(context);
});

app.MapGet("/health", (ScoringModel model) => new HealthResponse("ok", model.Version));
app.MapGet("/v1/model", (ScoringModel model) => ModelInfo.From(model));
app.MapPost("/v1/score", Score);

app.Run();

static IResult Score(ScoreRequest request, ScoringModel model)
{
    try
    {
        return Results.Ok(model.Score(request.Features));
    }
    catch (FeatureVectorException problem)
    {
        // Names come from the caller. Echoing all of them would let a 64 KB body buy a response many
        // times larger, so the response gives counts and the first few names.
        return Results.Problem(
            title: "Invalid feature vector",
            detail: $"{problem.Unknown.Count} unknown, {problem.Missing.Count} missing and {problem.NonFinite.Count} non-finite features",
            statusCode: StatusCodes.Status400BadRequest,
            extensions: new Dictionary<string, object?>
            {
                ["unknown"] = Shown(problem.Unknown),
                ["missing"] = Shown(problem.Missing),
                ["nonFinite"] = Shown(problem.NonFinite),
            });
    }
}

static string[] Shown(IReadOnlyList<string> names) =>
    [.. names.Take(MaxNamesShown).Select(Clip)];

static string Clip(string name)
{
    if (name.Length <= MaxNameLength)
    {
        return name;
    }

    // Never cut between the two halves of a surrogate pair: the JSON writer refuses a lone half.
    var end = char.IsHighSurrogate(name[MaxNameLength - 1]) ? MaxNameLength - 1 : MaxNameLength;
    return string.Concat(name.AsSpan(0, end), "...");
}

static string ModelPath(IServiceProvider services)
{
    var configured = services.GetRequiredService<IConfiguration>()["ClaimScope:ModelPath"];
    if (string.IsNullOrWhiteSpace(configured))
    {
        throw new InvalidOperationException(
            "ClaimScope:ModelPath is not set. Point it at web/data/model.json, for example with the ClaimScope__ModelPath environment variable.");
    }

    return Path.GetFullPath(configured, services.GetRequiredService<IHostEnvironment>().ContentRootPath);
}

internal sealed record ScoreRequest(IReadOnlyDictionary<string, double> Features);

internal sealed record HealthResponse(string Status, string ModelVersion);

internal sealed record ModelInfo(
    string Version,
    string TrainedAt,
    int TreeCount,
    IReadOnlyList<FeatureSpec> Features,
    Bands Bands,
    Conformal Conformal)
{
    public static ModelInfo From(ScoringModel model) => new(
        model.Version,
        ModelJson.FormatUtc(model.Bundle.TrainedAt),
        model.Bundle.Trees.Count,
        model.Bundle.Features,
        model.Bundle.Bands,
        model.Bundle.Conformal);
}

internal sealed partial class ModelStartup(ScoringModel model, ILogger<ModelStartup> logger) : IHostedService
{
    public Task StartAsync(CancellationToken cancellationToken)
    {
        Loaded(logger, model.Version, model.FeatureNames.Count, model.Bundle.Trees.Count);
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    [LoggerMessage(Level = LogLevel.Information, Message = "Serving model {Version} with {Features} features and {Trees} trees")]
    private static partial void Loaded(ILogger logger, string version, int features, int trees);
}

// The test host needs a public entry point type to start the app in memory.
public partial class Program;
