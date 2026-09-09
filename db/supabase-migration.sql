-- Supabase SQL migration for Aligned Visibility
-- Run this in the Supabase SQL editor to set up the metrics_cache table

-- Create metrics_cache table (matches the local SQLite schema)
CREATE TABLE IF NOT EXISTS metrics_cache (
  category TEXT NOT NULL,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  computed_at TIMESTAMP NOT NULL,
  PRIMARY KEY (category, key)
);

-- Create index for faster queries
CREATE INDEX IF NOT EXISTS idx_metrics_cache_category ON metrics_cache(category);

-- Set up Row Level Security (RLS) — allow public read, restrict writes to authenticated users
ALTER TABLE metrics_cache ENABLE ROW LEVEL SECURITY;

-- Public can read all metrics
CREATE POLICY "Enable read access for all users" ON metrics_cache
  FOR SELECT USING (true);

-- Only authenticated users (via service role key) can insert/update
CREATE POLICY "Enable insert/update for service role" ON metrics_cache
  FOR INSERT
  WITH CHECK (auth.role() = 'service_role');

CREATE POLICY "Enable update for service role" ON metrics_cache
  FOR UPDATE
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
