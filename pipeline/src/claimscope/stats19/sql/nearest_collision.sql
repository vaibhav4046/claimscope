-- For every claim point, the nearest real collision within $max_m metres and $max_days days.
-- Collisions and claims are bucketed into 0.01 degree cells (about 1.1 km by 0.55 to 0.7 km in
-- Great Britain). Each claim probes the cells within $reach of its own and the dates within
-- $max_days, so the haversine runs only on a handful of candidates per claim.
WITH offsets AS (
    SELECT dx, dy, dd
    FROM RANGE(-$reach, $reach + 1) AS a(dx),
         RANGE(-$reach, $reach + 1) AS b(dy),
         RANGE(-$max_days, $max_days + 1) AS c(dd)
),
claim_cells AS (
    SELECT
        row_no, loss_date, lat, lon,
        CAST(FLOOR(lon / $cell_deg) AS BIGINT) AS cell_x,
        CAST(FLOOR(lat / $cell_deg) AS BIGINT) AS cell_y
    FROM claim_points
),
probes AS (
    SELECT c.row_no, c.lat, c.lon, c.loss_date, c.cell_x + o.dx AS probe_x,
           c.cell_y + o.dy AS probe_y, c.loss_date + CAST(o.dd AS INTEGER) AS probe_date
    FROM claim_cells c
    CROSS JOIN offsets o
),
collision_cells AS (
    SELECT
        collision_index, collision_date, lat, lon, severity, number_of_vehicles,
        number_of_casualties,
        CAST(FLOOR(lon / $cell_deg) AS BIGINT) AS cell_x,
        CAST(FLOOR(lat / $cell_deg) AS BIGINT) AS cell_y
    FROM collisions
    WHERE lon IS NOT NULL AND lat IS NOT NULL
),
candidates AS (
    SELECT
        p.row_no,
        k.collision_index,
        k.severity,
        k.number_of_vehicles AS vehicles,
        k.number_of_casualties AS casualties,
        DATE_DIFF('day', p.loss_date, k.collision_date) AS days_diff,
        2.0 * 6371008.8 * ASIN(SQRT(
            POWER(SIN(RADIANS(k.lat - p.lat) / 2.0), 2)
            + COS(RADIANS(p.lat)) * COS(RADIANS(k.lat))
              * POWER(SIN(RADIANS(k.lon - p.lon) / 2.0), 2)
        )) AS distance_m
    FROM probes p
    JOIN collision_cells k
      ON k.cell_x = p.probe_x AND k.cell_y = p.probe_y AND k.collision_date = p.probe_date
),
ranked AS (
    SELECT *, ROW_NUMBER() OVER (
        PARTITION BY row_no ORDER BY distance_m, ABS(days_diff), collision_index
    ) AS position
    FROM candidates
    WHERE distance_m <= $max_m
)
SELECT
    c.row_no,
    r.collision_index IS NOT NULL AS found,
    r.collision_index,
    r.distance_m,
    r.days_diff,
    r.severity,
    r.vehicles,
    r.casualties
FROM claim_points c
LEFT JOIN ranked r ON r.row_no = c.row_no AND r.position = 1
ORDER BY c.row_no;
