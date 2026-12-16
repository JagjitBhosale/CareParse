CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, demo boolean NOT NULL DEFAULT false,
 revision bigint NOT NULL DEFAULT 0, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE, name text NOT NULL, password_hash text NOT NULL,
 created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE organization_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organizations, user_id uuid NOT NULL REFERENCES users,
 role text NOT NULL CHECK(role IN ('ADMIN','REVIEWER','STAFF')), UNIQUE(org_id,user_id),
 created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE refresh_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, user_id uuid NOT NULL, family uuid NOT NULL,
 digest text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, revoked_at timestamptz,
 FOREIGN KEY(org_id,user_id) REFERENCES organization_memberships(org_id,user_id),
 created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE INDEX sessions ON refresh_tokens(family);
CREATE TABLE patients (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organizations,
 first_name text NOT NULL,last_name text NOT NULL,dob date NOT NULL,gender text NOT NULL,contact text NOT NULL,mrn text NOT NULL,
 created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), UNIQUE(org_id,id), UNIQUE(org_id,mrn)
);
CREATE TABLE documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,patient_id uuid NOT NULL,
 filename text NOT NULL, mime text NOT NULL, bytes int NOT NULL, object_key text NOT NULL UNIQUE, sha256 text NOT NULL,
 version text NOT NULL, doc_type text NOT NULL, mode text NOT NULL CHECK(mode IN ('demo','gemini')),
 uploader uuid NOT NULL, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
 UNIQUE(org_id,id), UNIQUE(org_id,patient_id,id), UNIQUE(org_id,patient_id,sha256,version),
 FOREIGN KEY(org_id,patient_id) REFERENCES patients(org_id,id), FOREIGN KEY(org_id,uploader) REFERENCES organization_memberships(org_id,user_id)
);
CREATE TABLE processing_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,document_id uuid NOT NULL UNIQUE, status text NOT NULL DEFAULT 'QUEUED',
 progress int DEFAULT 0, attempts int DEFAULT 0, generation int DEFAULT 0, history jsonb DEFAULT '[]', error text, started_at timestamptz, finished_at timestamptz,
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),
 FOREIGN KEY(org_id,document_id) REFERENCES documents(org_id,id) ON DELETE CASCADE
);
CREATE TABLE document_pages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,document_id uuid NOT NULL,page int NOT NULL,content text NOT NULL,method text NOT NULL,
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),UNIQUE(org_id,document_id,page),
 FOREIGN KEY(org_id,document_id) REFERENCES documents(org_id,id) ON DELETE CASCADE
);
CREATE TABLE document_chunks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,patient_id uuid NOT NULL,document_id uuid NOT NULL,page int NOT NULL,
 chunk_index int NOT NULL,doc_type text NOT NULL,content text NOT NULL,embedding vector(768) NOT NULL, model text NOT NULL,
 search tsvector GENERATED ALWAYS AS (to_tsvector('english',content)) STORED,
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(), UNIQUE(document_id,page,chunk_index),
 FOREIGN KEY(org_id,patient_id,document_id) REFERENCES documents(org_id,patient_id,id) ON DELETE CASCADE,
 FOREIGN KEY(org_id,document_id,page) REFERENCES document_pages(org_id,document_id,page) ON DELETE CASCADE
);
CREATE TABLE clinical_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,patient_id uuid NOT NULL,document_id uuid NOT NULL UNIQUE,
 original jsonb NOT NULL, status text NOT NULL DEFAULT 'PENDING',reviewer uuid,approved_at timestamptz,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),
 UNIQUE(org_id,id),FOREIGN KEY(org_id,patient_id,document_id) REFERENCES documents(org_id,patient_id,id) ON DELETE CASCADE,
 FOREIGN KEY(org_id,reviewer) REFERENCES organization_memberships(org_id,user_id)
);
CREATE TABLE clinical_findings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,record_id uuid NOT NULL,category text NOT NULL,
 original_value text,value text NOT NULL,page int NOT NULL,quote text NOT NULL, evidence text NOT NULL,status text DEFAULT 'PENDING', reviewer uuid,reviewed_at timestamptz,
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),UNIQUE(org_id,record_id,id),
 FOREIGN KEY(org_id,record_id) REFERENCES clinical_records(org_id,id) ON DELETE CASCADE,
 FOREIGN KEY(org_id,reviewer) REFERENCES organization_memberships(org_id,user_id)
);
CREATE TABLE clinical_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, record_id uuid NOT NULL, finding_id uuid, reviewer uuid NOT NULL,
 action text NOT NULL,note text,before_value text,after_value text,created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
 FOREIGN KEY(org_id,record_id) REFERENCES clinical_records(org_id,id) ON DELETE CASCADE,
 FOREIGN KEY(org_id,record_id,finding_id) REFERENCES clinical_findings(org_id,record_id,id) ON DELETE CASCADE,
 FOREIGN KEY(org_id,reviewer) REFERENCES organization_memberships(org_id,user_id)
);
CREATE TABLE referrals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,patient_id uuid NOT NULL,referrer text NOT NULL, referral_date date NOT NULL,reviewer uuid,
 specialty text NOT NULL,missing text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',status text NOT NULL DEFAULT 'RECEIVED',
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(), UNIQUE(org_id,id), UNIQUE(org_id,patient_id,id),
 FOREIGN KEY(org_id,patient_id) REFERENCES patients(org_id,id), FOREIGN KEY(org_id,reviewer) REFERENCES organization_memberships(org_id,user_id)
);
CREATE TABLE referral_documents (
 org_id uuid NOT NULL,patient_id uuid NOT NULL,referral_id uuid NOT NULL,document_id uuid NOT NULL,PRIMARY KEY(referral_id,document_id),
 FOREIGN KEY(org_id,patient_id,referral_id) REFERENCES referrals(org_id,patient_id,id) ON DELETE CASCADE,
 FOREIGN KEY(org_id,patient_id,document_id) REFERENCES documents(org_id,patient_id,id) ON DELETE CASCADE
);
CREATE TABLE referral_status_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,referral_id uuid NOT NULL,status text NOT NULL,actor uuid NOT NULL,
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),
 FOREIGN KEY(org_id,referral_id) REFERENCES referrals(org_id,id),FOREIGN KEY(org_id,actor) REFERENCES organization_memberships(org_id,user_id)
);
CREATE TABLE conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,patient_id uuid NOT NULL,user_id uuid NOT NULL,title text NOT NULL,
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(), UNIQUE(org_id,id),
 FOREIGN KEY(org_id,patient_id) REFERENCES patients(org_id,id), FOREIGN KEY(org_id,user_id) REFERENCES organization_memberships(org_id,user_id)
);
CREATE TABLE messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,conversation_id uuid NOT NULL,question text NOT NULL,answer text NOT NULL,citations jsonb NOT NULL,
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),
 FOREIGN KEY(org_id,conversation_id) REFERENCES conversations(org_id,id) ON DELETE CASCADE
);
CREATE TABLE audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL,actor uuid NOT NULL,action text NOT NULL,target uuid,patient_id uuid,request_id text,
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),
 FOREIGN KEY(org_id,actor) REFERENCES organization_memberships(org_id,user_id), FOREIGN KEY(org_id,patient_id) REFERENCES patients(org_id,id)
);
CREATE TABLE api_usage_metrics (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL REFERENCES organizations,kind text NOT NULL,tokens int,success boolean DEFAULT true,
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now()
);
CREATE TABLE deletion_queue(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL REFERENCES organizations,object_key text NOT NULL UNIQUE);
CREATE INDEX doc_dates ON documents(org_id,created_at DESC);
CREATE INDEX patients_name ON patients(org_id,last_name,first_name);
CREATE INDEX jobs_status ON processing_jobs(status,updated_at);
CREATE INDEX jobs_tenant ON processing_jobs(org_id,created_at DESC);
CREATE INDEX review_queue ON clinical_records(org_id,patient_id,status);
CREATE INDEX referrals_queue ON referrals(org_id,patient_id,status);
CREATE INDEX history_scope ON referral_status_history(org_id,referral_id);
CREATE INDEX chat_scope ON conversations(org_id,user_id,patient_id);
CREATE INDEX chat_messages ON messages(org_id,conversation_id);
CREATE INDEX activity_scope ON audit_logs(org_id,created_at DESC);
CREATE INDEX metric_scope ON api_usage_metrics(org_id,kind);
CREATE INDEX chunks_scope ON document_chunks(org_id,patient_id,model);
CREATE INDEX chunks_keyword ON document_chunks USING gin(search);
CREATE INDEX chunks_cosine ON document_chunks USING hnsw(embedding vector_cosine_ops);
