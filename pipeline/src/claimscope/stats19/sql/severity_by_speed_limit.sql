SELECT
    speed_limit,
    COUNT(*) AS collisions,
    AVG(CASE WHEN severity IN ('fatal', 'serious') THEN 1.0 ELSE 0.0 END) AS killed_or_serious_share
FROM collisions
WHERE speed_limit IS NOT NULL
GROUP BY speed_limit
ORDER BY speed_limit;
