ALTER TABLE weekly_hours ADD COLUMN closed boolean NOT NULL DEFAULT false;
CREATE TABLE schedule_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id),
  location_id uuid NOT NULL REFERENCES locations(id), staff_id uuid REFERENCES staff(id),
  local_date date NOT NULL, closed boolean NOT NULL DEFAULT false,
  open_minute integer NOT NULL DEFAULT 540 CHECK (open_minute BETWEEN 0 AND 1439),
  close_minute integer NOT NULL DEFAULT 1080 CHECK (close_minute BETWEEN 1 AND 1440),
  break_start_minute integer, break_end_minute integer,
  note varchar(200) NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (open_minute < close_minute),
  CHECK ((break_start_minute IS NULL AND break_end_minute IS NULL) OR (break_start_minute >= open_minute AND break_start_minute < break_end_minute AND break_end_minute <= close_minute))
);
CREATE UNIQUE INDEX schedule_exceptions_location_unique ON schedule_exceptions(location_id,local_date) WHERE staff_id IS NULL;
CREATE UNIQUE INDEX schedule_exceptions_staff_unique ON schedule_exceptions(staff_id,local_date) WHERE staff_id IS NOT NULL;
