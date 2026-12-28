// Loads the TMDL semantic model with Microsoft's Tabular Object Model and checks its shape.
// This proves the files parse and every reference between tables resolves. It does not run
// DAX or Power Query: only Power BI Desktop can do that.
using Microsoft.AnalysisServices.Tabular;

var folder = args.Length > 0 ? args[0] : "../ClaimScope.SemanticModel/definition";
try
{
    var model = TmdlSerializer.DeserializeDatabaseFromFolder(folder).Model;
    foreach (var relationship in model.Relationships.OfType<SingleColumnRelationship>())
    {
        if (relationship.FromColumn is null || relationship.ToColumn is null)
        {
            Console.Error.WriteLine($"relationship {relationship.Name} has a missing column");
            return 1;
        }
    }
    var columns = model.Tables.Sum(table => table.Columns.Count);
    var measures = model.Tables.Sum(table => table.Measures.Count);
    Console.WriteLine(
        $"TMDL loaded: {model.Tables.Count} tables, {columns} columns, {measures} measures, "
            + $"{model.Relationships.Count} relationships");
    return model.Tables.Count > 0 && measures > 0 ? 0 : 1;
}
catch (Exception error)
{
    Console.Error.WriteLine($"TMDL did not load: {error.Message}");
    return 1;
}
