using System.Diagnostics.CodeAnalysis;
using System.Globalization;

namespace ClaimScope.Scoring;

/// <summary>
/// Structural integrity checks for a model bundle. A bundle that fails one of them would loop
/// forever, read out of bounds or quietly mis-score, so the loader refuses it. Every message names
/// the part of the bundle and the defect. These are the checks the TypeScript scorer gets from its
/// zod schema and from web/lib/model/validate.ts, with the same wording where the checks are shared.
/// </summary>
internal static class ModelValidator
{
    /// <summary>Slack for sums that Python and .NET may accumulate in a different order.</summary>
    private const double SumTolerance = 1e-9;

    public static void AssertValid(ModelBundle bundle)
    {
        CheckCounts(bundle);
        CheckFeatureNames(bundle);
        for (var i = 0; i < bundle.Trees.Count; i++)
        {
            CheckTree(bundle.Trees[i], i, bundle.Features.Count);
        }

        CheckBias(bundle);
        CheckCalibration(bundle.Calibration);
        CheckBands(bundle.Bands);
        CheckConformal(bundle.Conformal);
    }

    private static void CheckCounts(ModelBundle bundle)
    {
        if (bundle.Features.Count == 0)
        {
            Fail("features", "at least one feature is required");
        }

        if (bundle.Trees.Count == 0)
        {
            Fail("trees", "at least one tree is required");
        }

        // The JSON reader checks properties for null but not the elements of a list.
        if (bundle.Features.Any(feature => feature is null))
        {
            Fail("features", "a feature entry is null");
        }

        if (bundle.Trees.Any(tree => tree is null))
        {
            Fail("trees", "a tree entry is null");
        }
    }

    private static void CheckFeatureNames(ModelBundle bundle)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var feature in bundle.Features)
        {
            if (!seen.Add(feature.Name))
            {
                Fail("features", $"duplicate feature name \"{feature.Name}\"");
            }
        }
    }

    private static void CheckTree(Tree tree, int index, int featureCount)
    {
        var where = $"tree {index}";
        CheckLengths(tree, where);
        CheckFinite(tree.Threshold, where, "threshold");
        CheckFinite(tree.InternalValue, where, "internalValue");
        CheckFinite(tree.LeafValue, where, "leafValue");

        // A tree with no split is a single constant leaf; there is nothing to walk.
        if (tree.SplitFeature.Count > 0)
        {
            CheckShape(tree, featureCount, where);
        }
    }

    private static void CheckLengths(Tree tree, string where)
    {
        var nodeCount = tree.SplitFeature.Count;
        (string Name, int Length)[] sized =
        [
            ("threshold", tree.Threshold.Count),
            ("leftChild", tree.LeftChild.Count),
            ("rightChild", tree.RightChild.Count),
            ("internalValue", tree.InternalValue.Count),
        ];
        foreach (var (name, length) in sized)
        {
            if (length != nodeCount)
            {
                Fail(where, Inv($"{name} has {length} entries but splitFeature has {nodeCount}"));
            }
        }

        if (tree.LeafValue.Count != nodeCount + 1)
        {
            Fail(where, Inv($"{nodeCount} internal nodes need {nodeCount + 1} leaves but leafValue has {tree.LeafValue.Count}"));
        }
    }

    /// <summary>
    /// Depth-first walk from node 0 with explicit bounds checks. In a proper binary tree every
    /// internal node and every leaf is reached exactly once: a repeat is a cycle or a shared subtree,
    /// a miss is an orphan. This is also what guarantees that scoring a vector terminates.
    /// </summary>
    private static void CheckShape(Tree tree, int featureCount, string where)
    {
        var nodeCount = tree.SplitFeature.Count;
        var leafCount = tree.LeafValue.Count;
        var seenNode = new bool[nodeCount];
        var seenLeaf = new bool[leafCount];
        seenNode[0] = true;
        var nodesReached = 1;
        var leavesReached = 0;
        var pending = new Stack<int>();
        pending.Push(0);
        while (pending.TryPop(out var node))
        {
            var feature = tree.SplitFeature[node];
            if (feature < 0 || feature >= featureCount)
            {
                Fail(where, Inv($"node {node} splits on feature {feature}, outside 0..{featureCount - 1}"));
            }

            foreach (var child in new[] { tree.LeftChild[node], tree.RightChild[node] })
            {
                if (child >= 0)
                {
                    if (child >= nodeCount)
                    {
                        Fail(where, Inv($"node {node} points at internal node {child} of {nodeCount}"));
                    }

                    if (seenNode[child])
                    {
                        Fail(where, Inv($"internal node {child} is reached twice (cycle or shared subtree)"));
                    }

                    seenNode[child] = true;
                    nodesReached++;
                    pending.Push(child);
                }
                else
                {
                    var leaf = ~child;
                    if (leaf >= leafCount)
                    {
                        Fail(where, Inv($"node {node} points at leaf {leaf} of {leafCount}"));
                    }

                    if (seenLeaf[leaf])
                    {
                        Fail(where, Inv($"leaf {leaf} is reached twice"));
                    }

                    seenLeaf[leaf] = true;
                    leavesReached++;
                }
            }
        }

        if (nodesReached != nodeCount || leavesReached != leafCount)
        {
            Fail(
                where,
                Inv($"{nodeCount - nodesReached} internal nodes and {leafCount - leavesReached} leaves cannot be reached from node 0"));
        }
    }

    /// <summary>The value a tree contributes before any split is taken: its root mean, or its only leaf.</summary>
    private static double RootValue(Tree tree) =>
        tree.SplitFeature.Count == 0 ? tree.LeafValue[0] : tree.InternalValue[0];

    /// <summary>The contract defines bias as the sum of root values, which is what makes bias plus contributions equal raw.</summary>
    private static void CheckBias(ModelBundle bundle)
    {
        if (!double.IsFinite(bundle.Bias))
        {
            Fail("bias", "bias is not a finite number");
        }

        var expected = 0.0;
        foreach (var tree in bundle.Trees)
        {
            expected += RootValue(tree);
        }

        // A sum that overflows would make every score infinite, and the comparison below could not see it.
        if (!double.IsFinite(expected))
        {
            Fail("bias", "the tree root values sum to a number too large to score with");
        }

        if (Math.Abs(expected - bundle.Bias) > SumTolerance * Math.Max(1, Math.Abs(expected)))
        {
            Fail(
                "bias",
                Inv($"bias is {bundle.Bias} but the tree root values sum to {expected}, so bias plus the contributions would not reproduce the raw score"));
        }
    }

    private static void CheckCalibration(Calibration calibration)
    {
        var (x, y) = (calibration.X, calibration.Y);
        if (x.Count != y.Count)
        {
            Fail("calibration", Inv($"x has {x.Count} knots but y has {y.Count}"));
        }

        if (x.Count < 2)
        {
            Fail("calibration", Inv($"at least 2 knots are required but there are {x.Count}"));
        }

        CheckUnits(x, "calibration", "x");
        CheckUnits(y, "calibration", "y");
        for (var i = 1; i < x.Count; i++)
        {
            if (!(x[i] > x[i - 1]))
            {
                Fail("calibration", Inv($"x must strictly ascend but x[{i}] = {x[i]} follows {x[i - 1]}"));
            }

            if (y[i] < y[i - 1])
            {
                Fail("calibration", Inv($"y must not decrease but y[{i}] = {y[i]} follows {y[i - 1]}"));
            }
        }
    }

    private static void CheckBands(Bands bands)
    {
        CheckUnit(bands.Medium, "bands", "medium");
        CheckUnit(bands.High, "bands", "high");
        CheckUnit(bands.Critical, "bands", "critical");
        if (!(bands.Medium < bands.High && bands.High < bands.Critical))
        {
            Fail(
                "bands",
                Inv($"cut points must strictly ascend but medium is {bands.Medium}, high {bands.High}, critical {bands.Critical}"));
        }
    }

    private static void CheckConformal(Conformal conformal)
    {
        CheckUnit(conformal.Alpha, "conformal", "alpha");
        CheckUnit(conformal.Qhat, "conformal", "qhat");
    }

    private static void CheckFinite(IReadOnlyList<double> values, string where, string name)
    {
        foreach (var value in values)
        {
            if (!double.IsFinite(value))
            {
                Fail(where, $"{name} has a value that is not a finite number");
            }
        }
    }

    private static void CheckUnits(IReadOnlyList<double> values, string where, string name)
    {
        for (var i = 0; i < values.Count; i++)
        {
            if (!(values[i] >= 0 && values[i] <= 1))
            {
                Fail(where, Inv($"{name} must lie in [0, 1] but {name}[{i}] = {values[i]}"));
            }
        }
    }

    private static void CheckUnit(double value, string where, string name)
    {
        if (!(value >= 0 && value <= 1))
        {
            Fail(where, Inv($"{name} must lie in [0, 1] but it is {value}"));
        }
    }

    private static string Inv(FormattableString message) => message.ToString(CultureInfo.InvariantCulture);

    [DoesNotReturn]
    private static void Fail(string where, string message) =>
        throw new ModelBundleException($"model bundle is invalid: {where}: {message}");
}
