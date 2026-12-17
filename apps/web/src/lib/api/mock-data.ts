import type { Job } from '../types';

// Fictional companies and jobs. Used only until the API (docs/api-ingest.md) is live.
const base = { last_verified_at: '2026-12-16T08:00:00Z', status: 'active' as const, reports_closed: 0, reports_open: 0 };

export const MOCK_JOBS: Job[] = [
  {
    ...base, id: 'job_001', slug: 'ai-engineer-acme-ai-bengaluru-8f3a', title: 'AI Engineer', company_name: 'Acme AI',
    company_url: 'https://acme.example', description: 'Build retrieval and agent pipelines for enterprise customers.\n\nYou will own evaluation, tracing and deployment of LLM features.\n\nWe use Python, FastAPI and Qdrant.',
    location_text: 'Bengaluru, India', country_code: 'IN', country_name: 'India', city: 'Bengaluru', remote_type: 'hybrid', employment_type: 'full_time',
    skills: ['python', 'llm', 'rag'], salary_min: 2500000, salary_max: 4000000, salary_currency: 'INR', salary_period: 'year',
    apply_url: 'https://acme.example/careers/ai-engineer', posted_at: '2026-12-10T00:00:00Z', valid_through: '2027-01-10T00:00:00Z', reports_open: 4,
  },
  {
    ...base, id: 'job_002', slug: 'ml-engineer-northwind-labs-remote-2b71', title: 'Machine Learning Engineer', company_name: 'Northwind Labs',
    company_url: 'https://northwind.example', description: 'Train and ship forecasting models for supply chain customers.\n\nYou work with PyTorch, Spark and Airflow.\n\nFully remote within India.',
    location_text: 'Remote, India', country_code: 'IN', country_name: 'India', remote_type: 'remote', employment_type: 'full_time',
    skills: ['pytorch', 'spark', 'forecasting'], salary_min: 3000000, salary_max: 5000000, salary_currency: 'INR', salary_period: 'year',
    apply_url: 'https://northwind.example/jobs/ml-engineer', posted_at: '2026-12-12T00:00:00Z', valid_through: '2027-01-12T00:00:00Z', reports_open: 2,
  },
  {
    ...base, id: 'job_003', slug: 'backend-engineer-fastlane-pune-c940', title: 'Backend Engineer (FastAPI)', company_name: 'Fastlane',
    description: 'Design and run REST APIs on AWS.\n\nExpect ownership of services from schema to on-call.',
    location_text: 'Pune, India', country_code: 'IN', country_name: 'India', city: 'Pune', remote_type: 'onsite', employment_type: 'full_time',
    skills: ['python', 'fastapi', 'aws'], apply_url: 'https://fastlane.example/careers/backend', posted_at: '2026-12-08T00:00:00Z', valid_through: '2027-01-08T00:00:00Z',
  },
  {
    ...base, id: 'job_004', slug: 'data-engineer-lakehouse-co-remote-77de', title: 'Data Engineer', company_name: 'Lakehouse Co',
    description: 'Maintain dbt models and Snowflake warehouses.\n\nWork async with a team across Europe and India.',
    location_text: 'Remote, Worldwide', remote_type: 'remote', employment_type: 'contract',
    skills: ['dbt', 'snowflake', 'airflow'], salary_min: 60, salary_max: 90, salary_currency: 'USD', salary_period: 'hour',
    apply_url: 'https://lakehouse.example/contract-data-engineer', posted_at: '2026-12-14T00:00:00Z', valid_through: '2027-02-14T00:00:00Z', reports_open: 1,
  },
  {
    ...base, id: 'job_005', slug: 'ml-intern-brightpath-hyderabad-31aa', title: 'Machine Learning Intern', company_name: 'BrightPath',
    description: 'Six month internship on applied NLP.\n\nYou will pair with a senior engineer on a real product.',
    location_text: 'Hyderabad, India', country_code: 'IN', country_name: 'India', city: 'Hyderabad', remote_type: 'hybrid', employment_type: 'internship',
    skills: ['python', 'nlp'], salary_min: 30000, salary_max: 40000, salary_currency: 'INR', salary_period: 'month',
    apply_url: 'https://brightpath.example/internships/ml', posted_at: '2026-12-11T00:00:00Z', valid_through: '2027-01-11T00:00:00Z',
  },
  {
    ...base, id: 'job_006', slug: 'senior-ml-engineer-orbit-berlin-90c2', title: 'Senior ML Engineer', company_name: 'Orbit Systems',
    description: 'Lead the model serving platform.\n\nBerlin office, relocation support available.',
    location_text: 'Berlin, Germany', country_code: 'DE', country_name: 'Germany', city: 'Berlin', remote_type: 'onsite', employment_type: 'full_time',
    skills: ['python', 'kubernetes', 'mlops'], salary_min: 85000, salary_max: 110000, salary_currency: 'EUR', salary_period: 'year',
    apply_url: 'https://orbit.example/careers/senior-ml', posted_at: '2026-12-05T00:00:00Z', valid_through: '2027-01-05T00:00:00Z', reports_open: 3,
  },
  {
    ...base, id: 'job_007', slug: 'llm-evaluation-engineer-quill-remote-5e18', title: 'LLM Evaluation Engineer', company_name: 'Quill',
    description: 'Own evaluation harnesses for a writing assistant.\n\nPart-time, about 20 hours a week.',
    location_text: 'Remote, United States', country_code: 'US', country_name: 'United States', remote_type: 'remote', employment_type: 'part_time',
    skills: ['evaluation', 'python', 'ragas'], apply_url: 'https://quill.example/jobs/eval', posted_at: '2026-12-15T00:00:00Z', valid_through: '2027-01-15T00:00:00Z',
  },
  {
    ...base, id: 'job_008', slug: 'data-analyst-greenfield-chennai-a4b6', title: 'Data Analyst', company_name: 'Greenfield Energy',
    description: 'Report on energy usage across plants.\n\nSQL and dashboards day to day.',
    location_text: 'Chennai, India', country_code: 'IN', country_name: 'India', city: 'Chennai', remote_type: 'onsite', employment_type: 'full_time',
    skills: ['sql', 'dashboards'], salary_min: 900000, salary_max: 1400000, salary_currency: 'INR', salary_period: 'year',
    apply_url: 'https://greenfield.example/careers/analyst', posted_at: '2026-12-09T00:00:00Z', valid_through: '2027-01-09T00:00:00Z', reports_closed: 3, reports_open: 1, status: 'likely_closed',
  },
  {
    ...base, id: 'job_009', slug: 'platform-engineer-oldmill-bengaluru-1d02', title: 'Platform Engineer', company_name: 'OldMill',
    description: 'This role has expired and is kept for reference.',
    location_text: 'Bengaluru, India', country_code: 'IN', country_name: 'India', city: 'Bengaluru', remote_type: 'onsite', employment_type: 'full_time',
    skills: ['kubernetes'], apply_url: 'https://oldmill.example/careers/platform', posted_at: '2026-10-01T00:00:00Z', valid_through: '2026-11-01T00:00:00Z', status: 'expired', reports_closed: 5,
  },
];
