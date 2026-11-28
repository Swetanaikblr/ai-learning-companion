// Generates src/types/database.ts from supabase/migrations, in the same shape
// as `supabase gen types typescript`, without needing Docker or a linked project.
// Run with: npm run db:types:local
//
// Once a Supabase project is linked, `npm run db:types` (the official generator)
// can be used instead; both produce a compatible `Database` type.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabase } from "./pglite-supabase.mjs";

const SCHEMAS = ["public", "academic"];
const outFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src/types/database.ts");

const db = await createDatabase({ seed: false });
const q = async (sql, params) => (await db.query(sql, params)).rows;

const enums = await q(
  `select n.nspname as schema, t.typname as name, array_agg(e.enumlabel order by e.enumsortorder) as values
   from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
   where n.nspname = any($1) group by 1, 2 order by 1, 2`,
  [SCHEMAS],
);
const enumByType = new Map(enums.map((e) => [`${e.schema}.${e.name}`, e]));

function tsType(schema, typeSchema, typeName) {
  if (typeName.startsWith("_")) return `${tsType(schema, typeSchema, typeName.slice(1))}[]`;
  const enumInfo = enumByType.get(`${typeSchema}.${typeName}`);
  if (enumInfo) return `Database["${enumInfo.schema}"]["Enums"]["${enumInfo.name}"]`;
  switch (typeName) {
    case "bool": return "boolean";
    case "int2": case "int4": case "int8": case "float4": case "float8": case "numeric": return "number";
    case "json": case "jsonb": return "Json";
    default: return "string"; // uuid, text, date, time, timestamptz, interval, vector, ...
  }
}

const columns = await q(
  `select n.nspname as schema, c.relname as table, a.attname as name, a.attnum,
          tn.nspname as type_schema, t.typname as type_name, not a.attnotnull as nullable,
          a.atthasdef as has_default, a.attgenerated <> '' as generated, a.attidentity <> '' as identity
   from pg_attribute a
   join pg_class c on c.oid = a.attrelid and c.relkind in ('r', 'p')
   join pg_namespace n on n.oid = c.relnamespace
   join pg_type t on t.oid = a.atttypid
   join pg_namespace tn on tn.oid = t.typnamespace
   where n.nspname = any($1) and a.attnum > 0 and not a.attisdropped
   order by n.nspname, c.relname, a.attname`,
  [SCHEMAS],
);

const foreignKeys = await q(
  `select n.nspname as schema, c.relname as table, con.conname as name,
          array(select attname from pg_attribute where attrelid = con.conrelid and attnum = any(con.conkey) order by array_position(con.conkey, attnum)) as columns,
          rn.nspname as ref_schema, rc.relname as ref_table,
          array(select attname from pg_attribute where attrelid = con.confrelid and attnum = any(con.confkey) order by array_position(con.confkey, attnum)) as ref_columns,
          exists (
            select 1 from pg_constraint u
            where u.conrelid = con.conrelid and u.contype in ('p', 'u')
              and u.conkey::int2[] @> con.conkey::int2[] and u.conkey::int2[] <@ con.conkey::int2[]
          ) as one_to_one
   from pg_constraint con
   join pg_class c on c.oid = con.conrelid join pg_namespace n on n.oid = c.relnamespace
   join pg_class rc on rc.oid = con.confrelid join pg_namespace rn on rn.oid = rc.relnamespace
   where con.contype = 'f' and n.nspname = any($1)
   order by 1, 2, 3`,
  [SCHEMAS],
);

const functions = await q(
  `select n.nspname as schema, p.proname as name, p.proretset as returns_set, p.pronargdefaults as n_defaults,
          coalesce(p.proargnames, '{}') as arg_names, coalesce(p.proargmodes::text[], '{}') as arg_modes,
          array(select format_type(x, null) from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) x) as arg_type_names,
          array(select (select typname from pg_type where oid = x) from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) x) as arg_types,
          array(select (select nspname from pg_namespace where oid = (select typnamespace from pg_type where oid = x)) from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) x) as arg_type_schemas,
          rt.typname as return_type, rtn.nspname as return_type_schema, rt.typtype as return_typtype
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   join pg_type rt on rt.oid = p.prorettype
   join pg_namespace rtn on rtn.oid = rt.typnamespace
   where n.nspname = any($1) and rt.typname <> 'trigger' and p.prokind = 'f'
   order by 1, 2`,
  [SCHEMAS],
);
await db.close();

const indent = (text, n) => text.split("\n").map((l) => (l ? " ".repeat(n) + l : l)).join("\n");
const key = (name) => (/^[a-z_][a-z0-9_]*$/i.test(name) ? name : JSON.stringify(name));

function renderTable(schema, table) {
  const cols = columns.filter((c) => c.schema === schema && c.table === table);
  const row = cols.map((c) => `${key(c.name)}: ${tsType(schema, c.type_schema, c.type_name)}${c.nullable ? " | null" : ""}`);
  const insert = cols.map((c) => {
    if (c.generated) return `${key(c.name)}?: never`;
    const optional = c.nullable || c.has_default || c.identity;
    return `${key(c.name)}${optional ? "?" : ""}: ${tsType(schema, c.type_schema, c.type_name)}${c.nullable ? " | null" : ""}`;
  });
  const update = cols.map((c) =>
    c.generated ? `${key(c.name)}?: never` : `${key(c.name)}?: ${tsType(schema, c.type_schema, c.type_name)}${c.nullable ? " | null" : ""}`,
  );
  const rels = foreignKeys
    .filter((f) => f.schema === schema && f.table === table && f.ref_schema === schema)
    .map(
      (f) => `{
  foreignKeyName: ${JSON.stringify(f.name)}
  columns: ${JSON.stringify(f.columns)}
  isOneToOne: ${f.one_to_one}
  referencedRelation: ${JSON.stringify(f.ref_table)}
  referencedColumns: ${JSON.stringify(f.ref_columns)}
},`,
    );
  return `${key(table)}: {
  Row: {
${indent(row.join("\n"), 4)}
  }
  Insert: {
${indent(insert.join("\n"), 4)}
  }
  Update: {
${indent(update.join("\n"), 4)}
  }
  Relationships: [${rels.length ? `\n${indent(rels.join("\n"), 4)}\n  ` : ""}]
}`;
}

function renderFunction(fn) {
  const args = [];
  const returns = [];
  const inputCount = fn.arg_modes.length ? fn.arg_modes.filter((m) => m === "i" || m === "b").length : fn.arg_types.length;
  let inputIndex = 0;
  fn.arg_types.forEach((type, i) => {
    const mode = fn.arg_modes[i] ?? "i";
    const ts = tsType(fn.schema, fn.arg_type_schemas[i], type);
    if (mode === "i" || mode === "b") {
      const optional = inputIndex >= inputCount - fn.n_defaults;
      args.push(`${key(fn.arg_names[i])}${optional ? "?" : ""}: ${ts}`);
      inputIndex += 1;
    }
    if (mode === "t" || mode === "o" || mode === "b") returns.push(`${key(fn.arg_names[i])}: ${ts}`);
  });

  let ret;
  if (returns.length) ret = `{\n${indent(returns.join("\n"), 2)}\n}${fn.returns_set ? "[]" : ""}`;
  else if (fn.return_typtype === "c") {
    ret = `Database["${fn.return_type_schema}"]["Tables"]["${fn.return_type}"]["Row"]${fn.returns_set ? "[]" : ""}`;
  } else ret = `${tsType(fn.schema, fn.return_type_schema, fn.return_type)}${fn.returns_set ? "[]" : ""}`;

  return `${key(fn.name)}: {
  Args: ${args.length ? `{\n${indent(args.join("\n"), 4)}\n  }` : "Record<PropertyKey, never>"}
  Returns: ${indent(ret, 2).trimStart()}
}`;
}

function renderSchema(schema) {
  const tables = [...new Set(columns.filter((c) => c.schema === schema).map((c) => c.table))];
  const fns = functions.filter((f) => f.schema === schema);
  const schemaEnums = enums.filter((e) => e.schema === schema);
  const block = (items) => (items.length ? `{\n${indent(items.join("\n"), 2)}\n}` : "{\n  [_ in never]: never\n}");
  return `${schema}: {
  Tables: ${indent(block(tables.map((t) => renderTable(schema, t))), 2).trimStart()}
  Views: {
    [_ in never]: never
  }
  Functions: ${indent(block(fns.map(renderFunction)), 2).trimStart()}
  Enums: ${indent(block(schemaEnums.map((e) => `${key(e.name)}: ${e.values.map((v) => JSON.stringify(v)).join(" | ")}`)), 2).trimStart()}
  CompositeTypes: {
    [_ in never]: never
  }
}`;
}

const output = `// AUTO-GENERATED by scripts/db/generate-types.mjs from supabase/migrations.
// Do not edit by hand. Regenerate with \`npm run db:types:local\` after changing a migration.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
${indent(SCHEMAS.map(renderSchema).join("\n"), 2)}
};

type PublicSchema = Database["public"];

export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"];
export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T];
export type AcademicTables<T extends keyof Database["academic"]["Tables"]> = Database["academic"]["Tables"][T]["Row"];
`;

await writeFile(outFile, output);
console.log(`Wrote ${path.relative(process.cwd(), outFile)} (${columns.length} columns, ${functions.length} functions, ${enums.length} enums)`);
