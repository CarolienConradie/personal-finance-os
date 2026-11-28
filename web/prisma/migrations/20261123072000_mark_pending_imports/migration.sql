UPDATE "transactions" AS t
SET "status" = 'pending',
    "posted_at" = NULL
FROM "import_rows" AS r
JOIN "import_batches" AS b ON b."id" = r."import_batch_id"
WHERE r."transaction_id" = t."id"
  AND r."parsed_date" = t."occurred_on"
  AND r."parsed_amount_minor" = t."amount_minor"
  AND r."parsed_description" = t."description"
  AND t."status" <> 'pending'
  AND (
    lower(coalesce(r."raw_data" ->> 'status', '')) = 'pending'
    OR EXISTS (
      SELECT 1
      FROM jsonb_array_elements_text(
        CASE
          WHEN jsonb_typeof(r."raw_data" -> 'row') = 'array' THEN r."raw_data" -> 'row'
          ELSE '[]'::jsonb
        END
      ) AS value
      WHERE lower(btrim(value)) = 'pending'
    )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "import_batches" AS later
    WHERE later."account_id" = t."account_id"
      AND later."id" > b."id"
      AND later."statement_from" <= t."occurred_on"
      AND later."statement_to" >= t."occurred_on"
  );
