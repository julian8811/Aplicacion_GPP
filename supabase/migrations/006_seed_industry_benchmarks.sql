-- supabase/migrations/006_seed_industry_benchmarks.sql
-- Industry benchmarking database for restaurant/food service sector

CREATE TABLE IF NOT EXISTS industry_benchmarks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sector TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('PA', 'PO')),
    aspect TEXT NOT NULL,
    avg_score FLOAT NOT NULL CHECK (avg_score >= 0 AND avg_score <= 100),
    p25 FLOAT NOT NULL CHECK (p25 >= 0 AND p25 <= 100),
    p75 FLOAT NOT NULL CHECK (p75 >= 0 AND p75 <= 100),
    sample_size INTEGER NOT NULL DEFAULT 0,
    source TEXT DEFAULT 'GPP Internal Research 2024',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(sector, category, aspect)
);

-- Enable RLS
ALTER TABLE industry_benchmarks ENABLE ROW LEVEL SECURITY;

-- RLS policy: public read for all users
DROP POLICY IF EXISTS "Anyone can view benchmarks" ON industry_benchmarks;
DROP POLICY IF EXISTS "benchmarks_select_public" ON industry_benchmarks;
CREATE POLICY "benchmarks_select_public" ON industry_benchmarks
    FOR SELECT TO anon, authenticated
    USING (true);

-- Seed data for restaurant/food service sector.
-- Aspect names mirror backend/app/api/matrices.py (MATRIZ_PA / MATRIZ_PO).
INSERT INTO industry_benchmarks (sector, category, aspect, avg_score, p25, p75, sample_size, source) VALUES
-- PA (Administración) aspects
('restaurant', 'PA', 'PLANEACIÓN', 62.0, 48.0, 75.0, 342, 'GPP Internal Research 2024'),
('restaurant', 'PA', 'ORGANIZACIÓN', 60.0, 45.0, 74.0, 342, 'GPP Internal Research 2024'),
('restaurant', 'PA', 'DIRECCIÓN', 67.0, 54.0, 80.0, 342, 'GPP Internal Research 2024'),
('restaurant', 'PA', 'CONTROL', 60.0, 46.0, 73.0, 342, 'GPP Internal Research 2024'),

-- PO (Operaciones) aspects
('restaurant', 'PO', 'LOGÍSTICA DE COMPRAS', 68.0, 55.0, 81.0, 298, 'GPP Internal Research 2024'),
('restaurant', 'PO', 'GESTIÓN DE PRODUCCIÓN', 63.0, 50.0, 76.0, 298, 'GPP Internal Research 2024'),
('restaurant', 'PO', 'LOGÍSTICA EXTERNA', 58.0, 44.0, 72.0, 298, 'GPP Internal Research 2024')
ON CONFLICT (sector, category, aspect) DO UPDATE SET
    avg_score = EXCLUDED.avg_score,
    p25 = EXCLUDED.p25,
    p75 = EXCLUDED.p75,
    sample_size = EXCLUDED.sample_size,
    source = EXCLUDED.source;
