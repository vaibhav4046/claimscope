using System.Globalization;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace ClaimScope.Scoring;

/// <summary>
/// The JSON dialect of the model bundle and of every score the engine writes. It follows the
/// TypeScript contract: camelCase names, case-sensitive matching, numbers must be JSON numbers
/// (a string is refused), an enum is its name and never a number, a timestamp is UTC with a
/// trailing Z, and a required property cannot be missing or null.
/// </summary>
public static class ModelJson
{
    private const string UtcFormat = "yyyy-MM-dd'T'HH:mm:ss.FFFFFFF'Z'";

    public static JsonSerializerOptions Options { get; } = Create();

    /// <summary>UTC with a trailing Z, the form the TypeScript contract (z.iso.datetime) accepts.</summary>
    public static string FormatUtc(DateTimeOffset value) =>
        value.UtcDateTime.ToString(UtcFormat, CultureInfo.InvariantCulture);

    private static JsonSerializerOptions Create()
    {
        var options = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            RespectNullableAnnotations = true,
            RespectRequiredConstructorParameters = true,
            Converters =
            {
                // These outrank the converter on the enum type, which would accept 99, "1" and "a,b".
                new ExactNameEnumConverter<FeatureKind>(),
                new ExactNameEnumConverter<Band>(),
                new ExactNameEnumConverter<ConformalLabel>(),
                new UtcTimestampConverter(),
            },
        };
        options.MakeReadOnly(populateMissingResolver: true);
        return options;
    }

    /// <summary>
    /// An enum is exactly one of its wire names (the JsonStringEnumMemberName of each member), the
    /// way a zod enum is. The built-in converter also takes numbers, comma lists and other cases.
    /// </summary>
    private sealed class ExactNameEnumConverter<T> : JsonConverter<T>
        where T : struct, Enum
    {
        private static readonly Dictionary<string, T> ByName = typeof(T)
            .GetFields(BindingFlags.Public | BindingFlags.Static)
            .ToDictionary(
                field => field.GetCustomAttribute<JsonStringEnumMemberNameAttribute>()?.Name ?? field.Name,
                field => (T)field.GetValue(null)!,
                StringComparer.Ordinal);

        private static readonly Dictionary<T, string> NameOf = ByName.ToDictionary(pair => pair.Value, pair => pair.Key);

        public override T Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
            reader.TokenType == JsonTokenType.String && ByName.TryGetValue(reader.GetString()!, out var value)
                ? value
                : throw new JsonException($"expected one of: {string.Join(", ", ByName.Keys)}");

        public override void Write(Utf8JsonWriter writer, T value, JsonSerializerOptions options) =>
            writer.WriteStringValue(NameOf.TryGetValue(value, out var name)
                ? name
                : throw new JsonException($"{value} is not a named member of {typeof(T).Name}"));
    }

    /// <summary>
    /// Reads only an ISO timestamp that ends in Z. A value with no offset would be read as local
    /// time, so the same file would mean a different instant on a host in another time zone.
    /// </summary>
    private sealed class UtcTimestampConverter : JsonConverter<DateTimeOffset>
    {
        public override DateTimeOffset Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            var text = reader.TokenType == JsonTokenType.String ? reader.GetString() : null;
            if (text is not null
                && text.Length > 1
                && text[^1] == 'Z'
                && text.Contains('T', StringComparison.Ordinal)
                && DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var value))
            {
                return value;
            }

            throw new JsonException("a timestamp must be an ISO date and time in UTC ending in Z");
        }

        public override void Write(Utf8JsonWriter writer, DateTimeOffset value, JsonSerializerOptions options) =>
            writer.WriteStringValue(FormatUtc(value));
    }
}
