-- One row per vehicle in a known collision. is_car marks the car-type codes in lookups.CAR_TYPE_CODES.
CREATE OR REPLACE TABLE vehicles AS
WITH typed AS (
    SELECT
        collision_index,
        TRY_CAST(vehicle_reference AS INTEGER) AS vehicle_reference,
        TRY_CAST(vehicle_type AS INTEGER) AS vehicle_type_code,
        NULLIF(TRY_CAST(age_of_driver AS INTEGER), -1) AS age_of_driver,
        NULLIF(TRY_CAST(age_of_vehicle AS INTEGER), -1) AS age_of_vehicle,
        NULLIF(TRY_CAST(engine_capacity_cc AS INTEGER), -1) AS engine_capacity_cc
    FROM raw_vehicle
),
deduped AS (
    SELECT * FROM typed
    WHERE vehicle_reference IS NOT NULL
    QUALIFY ROW_NUMBER() OVER (
        PARTITION BY collision_index, vehicle_reference ORDER BY vehicle_type_code
    ) = 1
)
SELECT
    d.collision_index,
    d.vehicle_reference,
    d.vehicle_type_code,
    COALESCE(t.label, 'Unknown') AS vehicle_type,
    COALESCE(t.is_car, FALSE) AS is_car,
    d.age_of_driver,
    d.age_of_vehicle,
    d.engine_capacity_cc
FROM deduped d
SEMI JOIN collisions c USING (collision_index)
LEFT JOIN lk_vehicle_type t ON t.code = d.vehicle_type_code;
