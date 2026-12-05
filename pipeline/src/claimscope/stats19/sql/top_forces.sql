WITH per_force AS (
    SELECT police_force AS force, COUNT(*) AS collisions
    FROM collisions
    WHERE police_force <> 'Unknown'
    GROUP BY police_force
),
ranked AS (
    SELECT force, collisions, RANK() OVER (ORDER BY collisions DESC) AS position
    FROM per_force
)
SELECT force, collisions FROM ranked WHERE position <= $top ORDER BY collisions DESC, force;
