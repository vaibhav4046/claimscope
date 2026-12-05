-- Zero-filled grid: day_of_week 1 (Monday) to 7 (Sunday) by hour 0 to 23.
WITH grid AS (
    SELECT d AS day_of_week, h AS hour
    FROM RANGE(1, 8) AS days(d), RANGE(0, 24) AS hours(h)
),
counts AS (
    SELECT day_of_week, hour, COUNT(*) AS collisions
    FROM collisions
    WHERE hour BETWEEN 0 AND 23
    GROUP BY day_of_week, hour
)
SELECT g.day_of_week, g.hour, COALESCE(c.collisions, 0) AS collisions
FROM grid g
LEFT JOIN counts c USING (day_of_week, hour)
ORDER BY g.day_of_week, g.hour;
