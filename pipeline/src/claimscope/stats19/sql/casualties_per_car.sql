-- Share of car-type vehicles by number of injured occupants. Every collision here is an injury
-- collision, and a car with no injured occupant (for example a pedestrian was hit) counts as zero.
WITH cars AS (
    SELECT collision_index, vehicle_reference FROM vehicles WHERE is_car
),
occupants AS (
    SELECT collision_index, vehicle_reference, COUNT(*) AS injured
    FROM casualties
    WHERE is_occupant
    GROUP BY collision_index, vehicle_reference
),
per_car AS (
    SELECT COALESCE(o.injured, 0) AS casualties
    FROM cars c
    LEFT JOIN occupants o USING (collision_index, vehicle_reference)
),
counts AS (
    SELECT casualties, COUNT(*) AS vehicles FROM per_car GROUP BY casualties
)
SELECT casualties, vehicles, vehicles / SUM(vehicles) OVER () AS share
FROM counts
ORDER BY casualties;
