-- One row per casualty in a known collision. is_occupant marks drivers, riders and passengers.
CREATE OR REPLACE TABLE casualties AS
WITH typed AS (
    SELECT
        collision_index,
        TRY_CAST(vehicle_reference AS INTEGER) AS vehicle_reference,
        TRY_CAST(casualty_reference AS INTEGER) AS casualty_reference,
        TRY_CAST(casualty_class AS INTEGER) AS casualty_class_code,
        NULLIF(TRY_CAST(age_of_casualty AS INTEGER), -1) AS age_of_casualty,
        TRY_CAST(casualty_severity AS INTEGER) AS severity_code
    FROM raw_casualty
),
deduped AS (
    SELECT * FROM typed
    WHERE casualty_reference IS NOT NULL
    QUALIFY ROW_NUMBER() OVER (
        PARTITION BY collision_index, casualty_reference ORDER BY vehicle_reference
    ) = 1
)
SELECT
    d.collision_index,
    d.vehicle_reference,
    d.casualty_reference,
    COALESCE(c.label, 'Unknown') AS casualty_class,
    COALESCE(c.is_occupant, FALSE) AS is_occupant,
    d.age_of_casualty,
    LOWER(s.label) AS severity
FROM deduped d
SEMI JOIN collisions k USING (collision_index)
LEFT JOIN lk_casualty_class c ON c.code = d.casualty_class_code
LEFT JOIN lk_severity s ON s.code = d.severity_code;
