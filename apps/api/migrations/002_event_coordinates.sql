ALTER TABLE events
  ADD COLUMN latitude double precision NULL,
  ADD COLUMN longitude double precision NULL,
  ADD COLUMN location_label text NULL;

ALTER TABLE events
  ADD CONSTRAINT events_coordinates_pair_check CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (
      latitude IS NOT NULL
      AND longitude IS NOT NULL
      AND latitude BETWEEN -90 AND 90
      AND longitude BETWEEN -180 AND 180
    )
  ),
  ADD CONSTRAINT events_location_label_nonblank CHECK (
    location_label IS NULL OR btrim(location_label) <> ''
  );
