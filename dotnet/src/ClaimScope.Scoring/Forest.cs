namespace ClaimScope.Scoring;

/// <summary>
/// All trees side by side in flat arrays. Node and leaf indices are global, so one walk needs no
/// per-tree lookups. A forest is immutable after Compile and safe to walk from many threads.
/// </summary>
internal sealed class Forest
{
    private readonly int[] roots;
    private readonly int[] feature;
    private readonly double[] threshold;

    /// <summary>A child at or above zero is a global node index; a child below zero is the leaf ~child, a global leaf index.</summary>
    private readonly int[] left;
    private readonly int[] right;
    private readonly double[] nodeValue;
    private readonly double[] leafValue;

    /// <summary>Output of trees that never split. They add to raw but explain nothing.</summary>
    private readonly double constant;

    private Forest(
        int[] roots,
        int[] feature,
        double[] threshold,
        int[] left,
        int[] right,
        double[] nodeValue,
        double[] leafValue,
        double constant)
    {
        this.roots = roots;
        this.feature = feature;
        this.threshold = threshold;
        this.left = left;
        this.right = right;
        this.nodeValue = nodeValue;
        this.leafValue = leafValue;
        this.constant = constant;
    }

    public static Forest Compile(IReadOnlyList<Tree> trees)
    {
        var split = trees.Where(tree => tree.SplitFeature.Count > 0).ToArray();
        var nodeTotal = split.Sum(tree => tree.SplitFeature.Count);
        var leafTotal = split.Sum(tree => tree.LeafValue.Count);
        var roots = new int[split.Length];
        var feature = new int[nodeTotal];
        var threshold = new double[nodeTotal];
        var left = new int[nodeTotal];
        var right = new int[nodeTotal];
        var nodeValue = new double[nodeTotal];
        var leafValue = new double[leafTotal];

        var constant = 0.0;
        foreach (var tree in trees)
        {
            if (tree.SplitFeature.Count == 0)
            {
                constant += tree.LeafValue[0];
            }
        }

        var nodeBase = 0;
        var leafBase = 0;
        for (var t = 0; t < split.Length; t++)
        {
            var tree = split[t];
            roots[t] = nodeBase;
            for (var i = 0; i < tree.SplitFeature.Count; i++)
            {
                feature[nodeBase + i] = tree.SplitFeature[i];
                threshold[nodeBase + i] = tree.Threshold[i];
                left[nodeBase + i] = GlobalChild(tree.LeftChild[i], nodeBase, leafBase);
                right[nodeBase + i] = GlobalChild(tree.RightChild[i], nodeBase, leafBase);
                nodeValue[nodeBase + i] = tree.InternalValue[i];
            }

            for (var i = 0; i < tree.LeafValue.Count; i++)
            {
                leafValue[leafBase + i] = tree.LeafValue[i];
            }

            nodeBase += tree.SplitFeature.Count;
            leafBase += tree.LeafValue.Count;
        }

        return new Forest(roots, feature, threshold, left, right, nodeValue, leafValue, constant);
    }

    /// <summary>
    /// Walk every tree for the vector in x. Returns raw (the sum of leaf values) and fills parts with
    /// the Saabas attribution: each step down a path credits its split feature with the change in
    /// node value, so the parts sum to raw minus the sum of the root values. The loop ends because
    /// ModelValidator proved every tree is a finite binary tree.
    /// </summary>
    public double Walk(ReadOnlySpan<double> x, Span<double> parts)
    {
        parts.Clear();
        var raw = constant;
        for (var t = 0; t < roots.Length; t++)
        {
            var node = roots[t];
            while (true)
            {
                var split = feature[node];
                var next = x[split] <= threshold[node] ? left[node] : right[node];
                if (next >= 0)
                {
                    parts[split] += nodeValue[next] - nodeValue[node];
                    node = next;
                }
                else
                {
                    var leaf = leafValue[~next];
                    parts[split] += leaf - nodeValue[node];
                    raw += leaf;
                    break;
                }
            }
        }

        return raw;
    }

    private static int GlobalChild(int child, int nodeBase, int leafBase) =>
        child >= 0 ? child + nodeBase : ~(~child + leafBase);
}
