using ClaimScope.Scoring;

namespace ClaimScope.Tests;

/// <summary>
/// Model bundles built in code. Tiny is small enough to score by hand: every leaf, node value and
/// cut point is a dyadic rational, so raw scores and contributions are exact in binary floating point.
/// </summary>
internal static class Bundles
{
    public static FeatureSpec Spec(string name) => new(name, "test feature", FeatureKind.Numeric);

    /// <summary>
    /// Features are listed as speed, amount, age so that alphabetical order (age, amount, speed)
    /// differs from model order, which the tie-breaking tests need. Bias is the sum of the three
    /// root values: 0.25 + 0.25 + 0.
    /// </summary>
    public static ModelBundle Tiny() => new(
        "tiny-test-1",
        new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero),
        [Spec("speed"), Spec("amount"), Spec("age")],
        [
            // speed <= 1 ? (amount <= 0.5 ? leaf0 : leaf1) : leaf2
            new Tree([0, 1], [1, 0.5], [1, -1], [-3, -2], [0.25, -0.25], [-1, 0.5, 1]),
            // age <= 2 ? leaf0 : (speed <= 3 ? leaf1 : leaf2)
            new Tree([2, 0], [2, 3], [-1, -2], [1, -3], [0.25, 0.5], [0.25, -0.5, 1.5]),
            // amount <= 1 ? leaf0 : leaf1
            new Tree([1], [1], [-1], [-2], [0], [-0.5, 0.5]),
        ],
        0.5,
        new Calibration([0.125, 0.5, 0.75], [0.0625, 0.5, 0.9375]),
        new Bands(0.2, 0.5, 0.8),
        new Conformal(0.1, 0.75));

    public static ModelBundle WithTree(this ModelBundle bundle, int index, Func<Tree, Tree> change) =>
        bundle with { Trees = [.. bundle.Trees.Select((tree, i) => i == index ? change(tree) : tree)] };

    public static IReadOnlyList<T> Set<T>(this IReadOnlyList<T> list, int index, T value) =>
        [.. list.Select((item, i) => i == index ? value : item)];

    public static IReadOnlyList<T> Pop<T>(this IReadOnlyList<T> list) => [.. list.SkipLast(1)];

    public static IReadOnlyList<T> Push<T>(this IReadOnlyList<T> list, T value) => [.. list, value];

    /// <summary>A valid forest of complete trees with random splits, the same on every run.</summary>
    public static ModelBundle Synthetic(int treeCount, int depth, int featureCount, int seed)
    {
        var random = new Random(seed);
        var trees = Enumerable.Range(0, treeCount).Select(_ => CompleteTree(depth, featureCount, random)).ToArray();
        var bias = 0.0;
        foreach (var tree in trees)
        {
            bias += tree.InternalValue[0];
        }

        return new ModelBundle(
            $"synthetic-{treeCount}x{depth}",
            new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero),
            [.. Enumerable.Range(0, featureCount).Select(i => Spec($"f{i:D2}"))],
            trees,
            bias,
            new Calibration([0, 0.25, 0.5, 0.75, 1], [0, 0.1, 0.4, 0.8, 1]),
            new Bands(0.2, 0.5, 0.8),
            new Conformal(0.1, 0.7));
    }

    /// <summary>A complete binary tree in heap order, with leaf means as node values.</summary>
    private static Tree CompleteTree(int depth, int featureCount, Random random)
    {
        var internalCount = (1 << depth) - 1;
        var leafCount = 1 << depth;
        var firstLeafParent = (1 << (depth - 1)) - 1;
        var leafValue = Enumerable.Range(0, leafCount).Select(_ => (random.NextDouble() * 2) - 1).ToArray();
        var splitFeature = Enumerable.Range(0, internalCount).Select(_ => random.Next(featureCount)).ToArray();
        var threshold = Enumerable.Range(0, internalCount).Select(_ => random.NextDouble()).ToArray();
        var left = new int[internalCount];
        var right = new int[internalCount];
        for (var i = 0; i < internalCount; i++)
        {
            if (i < firstLeafParent)
            {
                left[i] = (2 * i) + 1;
                right[i] = (2 * i) + 2;
            }
            else
            {
                var firstLeaf = 2 * (i - firstLeafParent);
                left[i] = ~firstLeaf;
                right[i] = ~(firstLeaf + 1);
            }
        }

        var internalValue = new double[internalCount];
        double Mean(int child) => child >= 0 ? internalValue[child] : leafValue[~child];
        for (var i = internalCount - 1; i >= 0; i--)
        {
            internalValue[i] = (Mean(left[i]) + Mean(right[i])) / 2;
        }

        return new Tree(splitFeature, threshold, left, right, internalValue, leafValue);
    }
}
