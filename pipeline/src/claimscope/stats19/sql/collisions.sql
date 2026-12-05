-- One row per STATS19 collision (injury collisions only, as published by DfT).
-- Raw columns are all text, so every cast is a TRY_CAST and bad values become NULL, never errors.
-- Lookup tables (lk_*) are registered from claimscope.stats19.lookups.
CREATE OR REPLACE TABLE collisions AS
WITH typed AS (
    SELECT
        collision_index,
        TRY_CAST(collision_year AS INTEGER) AS collision_year,
        CAST(TRY_STRPTIME(date, '%d/%m/%Y') AS DATE) AS collision_date,
        TRY_CAST(SPLIT_PART("time", ':', 1) AS INTEGER) AS hour,
        TRY_CAST(longitude AS DOUBLE) AS lon,
        TRY_CAST(latitude AS DOUBLE) AS lat,
        TRY_CAST(police_force AS INTEGER) AS police_force_code,
        TRY_CAST(collision_severity AS INTEGER) AS severity_code,
        TRY_CAST(number_of_vehicles AS INTEGER) AS number_of_vehicles,
        TRY_CAST(number_of_casualties AS INTEGER) AS number_of_casualties,
        TRY_CAST(road_type AS INTEGER) AS road_type_code,
        CASE WHEN TRY_CAST(speed_limit AS INTEGER) IN (20, 30, 40, 50, 60, 70)
             THEN TRY_CAST(speed_limit AS INTEGER) END AS speed_limit,
        TRY_CAST(junction_detail_historic AS INTEGER) AS junction_historic,
        TRY_CAST(junction_detail AS INTEGER) AS junction_new,
        TRY_CAST(light_conditions AS INTEGER) AS light_code,
        TRY_CAST(weather_conditions AS INTEGER) AS weather_code,
        TRY_CAST(did_police_officer_attend_scene_of_accident AS INTEGER) AS attend_code
    FROM raw_collision
),
unique_collisions AS (
    SELECT * FROM typed
    WHERE collision_date IS NOT NULL AND severity_code IN (1, 2, 3)
    QUALIFY ROW_NUMBER() OVER (PARTITION BY collision_index ORDER BY collision_year DESC) = 1
),
junction_resolved AS (
    -- 2024 rows often hold only the newer junction field, so fall back to it through lk_junction_new.
    SELECT
        u.*,
        COALESCE(
            CASE WHEN u.junction_historic <> -1 THEN u.junction_historic END,
            n.historic_code,
            CASE WHEN u.junction_new IN (0, 99) THEN u.junction_new END,
            99
        ) AS junction_code
    FROM unique_collisions u
    LEFT JOIN lk_junction_new n ON n.code = u.junction_new
)
SELECT
    j.collision_index,
    j.collision_year,
    j.collision_date,
    ISODOW(j.collision_date) AS day_of_week,
    j.hour,
    j.lon,
    j.lat,
    j.police_force_code,
    COALESCE(f.label, 'Unknown') AS police_force,
    LOWER(s.label) AS severity,
    j.number_of_vehicles,
    j.number_of_casualties,
    COALESCE(r.label, 'Unknown') AS road_type,
    j.speed_limit,
    COALESCE(NULLIF(jd.label, 'unknown (self reported)'), 'Unknown') AS junction_detail,
    COALESCE(l.label, 'Unknown') AS light_conditions,
    COALESCE(w.label, 'Unknown') AS weather,
    COALESCE(j.attend_code = 1, FALSE) AS police_attended
FROM junction_resolved j
JOIN lk_severity s ON s.code = j.severity_code
LEFT JOIN lk_police_force f ON f.code = j.police_force_code
LEFT JOIN lk_road_type r ON r.code = j.road_type_code
LEFT JOIN lk_junction jd ON jd.code = j.junction_code
LEFT JOIN lk_light l ON l.code = j.light_code
LEFT JOIN lk_weather w ON w.code = j.weather_code;
