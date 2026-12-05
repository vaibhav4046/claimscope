-- Pointy-top hexagonal bins over lon/lat (axial coordinates, cube rounding).
-- Longitude is scaled by cos(reference latitude) so cells look regular on a map of Great Britain.
WITH planar AS (
    SELECT (lon - $ref_lon) * $lon_scale AS x, lat AS y
    FROM collisions
    WHERE lon IS NOT NULL AND lat IS NOT NULL
),
fractional AS (
    SELECT
        (SQRT(3.0) / 3.0 * x - y / 3.0) / $size AS qf,
        (2.0 / 3.0 * y) / $size AS rf
    FROM planar
),
rounded AS (
    SELECT qf, rf, -qf - rf AS sf, ROUND(qf) AS rq, ROUND(rf) AS rr, ROUND(-qf - rf) AS rs
    FROM fractional
),
snapped AS (
    -- Cube rounding fixes the coordinate with the largest rounding error so q + r + s stays 0.
    SELECT
        CASE WHEN ABS(rq - qf) > ABS(rr - rf) AND ABS(rq - qf) > ABS(rs - sf)
             THEN -rr - rs ELSE rq END AS q,
        CASE WHEN (ABS(rq - qf) > ABS(rr - rf) AND ABS(rq - qf) > ABS(rs - sf))
                  OR ABS(rr - rf) > ABS(rs - sf)
             THEN rr ELSE -rq - rs END AS r
    FROM rounded
),
cells AS (
    SELECT q, r, COUNT(*) AS collisions FROM snapped GROUP BY q, r
)
SELECT
    ROUND($size * (SQRT(3.0) * q + SQRT(3.0) / 2.0 * r) / $lon_scale + $ref_lon, 4) AS lon,
    ROUND($size * 1.5 * r, 4) AS lat,
    collisions AS count
FROM cells
ORDER BY collisions DESC, lat, lon;
