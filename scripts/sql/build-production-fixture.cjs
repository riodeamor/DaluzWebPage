// Reconstructs the inspected public schema only, with synthetic Auth users.
// Never connects to Supabase; input contains catalog metadata, not customer rows.
const ident=s=>'"'+s.replace(/"/g,'""')+'"';
const literal=s=>"'"+s.replace(/'/g,"''")+"'";
module.exports=function buildFixture(catalog){
 const tables=[...new Set(catalog.columns.map(c=>c.table_name))];
 const relevant=catalog.functions.filter(f=>f.definition);
 let sql='CREATE EXTENSION "uuid-ossp"; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);\n';
 const roles=new Set(['anon','authenticated','service_role','supabase_auth_admin']);
 for(const f of relevant){roles.add(f.owner);for(const acl of f.acl||[]){const r=acl.split('=')[0];if(r)roles.add(r);}}
 for(const role of roles)if(role!=='postgres'){const metadata=catalog.roles.find(r=>r.name===role);sql+=`CREATE ROLE ${ident(role)} NOLOGIN ${metadata?.bypassrls?'BYPASSRLS':'NOBYPASSRLS'};\n`;}
 sql+='GRANT anon,authenticated,service_role TO postgres; GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role,postgres;\n';
 for(const name of new Set(catalog.enums.map(e=>e.name))){const labels=catalog.enums.filter(e=>e.name===name).sort((a,b)=>a.sort-b.sort).map(e=>literal(e.label));sql+=`CREATE TYPE public.${ident(name)} AS ENUM(${labels.join(',')});\n`;}
 const pure=relevant.filter(f=>f.signature.startsWith('auth.')||f.signature.startsWith('catalog_normalize('));
 for(const f of pure)sql+=f.definition+';\n';
 for(const table of tables){const columns=catalog.columns.filter(c=>c.table_name===table).map(c=>`${ident(c.column_name)} ${c.type}${c.generated==='s'?` GENERATED ALWAYS AS (${c.default}) STORED`:c.default?' DEFAULT '+c.default:''}${c.not_null?' NOT NULL':''}`);sql+=`CREATE TABLE public.${ident(table)}(${columns.join(',')});\n`;}
 for(const c of [...catalog.constraints].sort((a,b)=>Number(a.definition.startsWith('FOREIGN KEY'))-Number(b.definition.startsWith('FOREIGN KEY'))))sql+=`ALTER TABLE public.${ident(c.table_name)} ADD CONSTRAINT ${ident(c.name)} ${c.definition};\n`;
 const constraintIndexes=new Set(catalog.constraints.filter(c=>/^(PRIMARY KEY|UNIQUE)/.test(c.definition)).map(c=>c.name));
 for(const index of catalog.indexes)if(!constraintIndexes.has(index.indexname))sql+=index.indexdef+';\n';
 for(const f of relevant.filter(f=>!pure.includes(f)))sql+=f.definition+';\n';
 for(const tr of catalog.triggers){sql+=tr.definition+';\n';if(tr.enabled!=='O')sql+=`ALTER TABLE public.${ident(tr.table_name)} ${tr.enabled==='D'?'DISABLE':tr.enabled==='A'?'ENABLE ALWAYS':'ENABLE REPLICA'} TRIGGER ${ident(tr.name)};\n`;}
 for(const f of relevant){sql+=`REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;\n`;if(f.acl===null){sql+=`GRANT EXECUTE ON FUNCTION ${f.signature} TO PUBLIC;\n`;}else for(const acl of f.acl||[]){const [role,privileges]=acl.split('=');if(privileges.startsWith('X'))sql+=`GRANT EXECUTE ON FUNCTION ${f.signature} TO ${role?ident(role):'PUBLIC'};\n`;}}
 for(const p of catalog.policies.filter(p=>tables.includes(p.tablename)))sql+=`CREATE POLICY ${ident(p.policyname)} ON public.${ident(p.tablename)} AS ${p.permissive} FOR ${p.cmd} TO ${p.roles.map(r=>r==='public'?'PUBLIC':ident(r)).join(',')} ${p.qual?'USING ('+p.qual+')':''} ${p.with_check?'WITH CHECK ('+p.with_check+')':''};\n`;
 for(const g of catalog.grants.filter(g=>tables.includes(g.table_name)&&['anon','authenticated','service_role','PUBLIC'].includes(g.grantee)))sql+=`GRANT ${g.privilege_type} ON public.${ident(g.table_name)} TO ${g.grantee==='PUBLIC'?'PUBLIC':ident(g.grantee)};\n`;
 for(const r of catalog.rls.filter(r=>tables.includes(r.table))){sql+=`ALTER TABLE public.${ident(r.table)} ${r.enabled?'ENABLE':'DISABLE'} ROW LEVEL SECURITY;\n`;if(r.forced)sql+=`ALTER TABLE public.${ident(r.table)} FORCE ROW LEVEL SECURITY;\n`;}
 // Public tables/functions are owned by postgres in this inspected project.
 if(catalog.rls.some(r=>tables.includes(r.table)&&r.owner!=='postgres'))throw new Error('Unexpected public owner: extend fixture before testing');
 sql+='ALTER SCHEMA auth OWNER TO supabase_auth_admin; ALTER TABLE auth.users OWNER TO supabase_auth_admin; GRANT SELECT,INSERT,REFERENCES ON auth.users TO postgres;\n';
 for(const f of relevant)if(f.owner!=='postgres')sql+=`ALTER FUNCTION ${f.signature} OWNER TO ${ident(f.owner)};\n`;
 // Same relevant role flags as production; retain superuser only during fixture bootstrap.
 const owner=catalog.roles.find(r=>r.name==='postgres');sql+=`GRANT fixture_bootstrap TO postgres; SET ROLE fixture_bootstrap; ALTER ROLE postgres ${owner.bypassrls?'BYPASSRLS':'NOBYPASSRLS'}; ALTER ROLE postgres ${owner.super?'SUPERUSER':'NOSUPERUSER'}; RESET ROLE;\n`;
 return {sql,tables};
};
