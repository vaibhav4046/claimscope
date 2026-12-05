using System.Text.Json;
using System.Text.Json.Serialization;

/// <summary>
/// Reads the feature map of a score request. The default dictionary reader keeps the last of a
/// repeated key, so a gateway that read the first would score a different value than this service.
/// A repeated name is refused instead, and so is anything that is not a JSON number.
/// </summary>
internal sealed class UniqueKeyFeatures : JsonConverter<IReadOnlyDictionary<string, double>>
{
    public override IReadOnlyDictionary<string, double>? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType == JsonTokenType.Null)
        {
            return null;
        }

        if (reader.TokenType != JsonTokenType.StartObject)
        {
            throw new JsonException("features must be an object");
        }

        var features = new Dictionary<string, double>(StringComparer.Ordinal);
        while (reader.Read() && reader.TokenType == JsonTokenType.PropertyName)
        {
            var name = reader.GetString() ?? throw new JsonException("a feature name is missing");
            if (!reader.Read() || reader.TokenType != JsonTokenType.Number)
            {
                throw new JsonException("a feature value must be a JSON number");
            }

            if (!features.TryAdd(name, reader.GetDouble()))
            {
                throw new JsonException("a feature name appears twice");
            }
        }

        return features;
    }

    public override void Write(Utf8JsonWriter writer, IReadOnlyDictionary<string, double> value, JsonSerializerOptions options) =>
        throw new NotSupportedException("the service only reads feature maps");
}
