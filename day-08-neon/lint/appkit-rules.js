// Oxlint JS plugin with App Builder rules. Plain ESLint rule objects (no @oxlint/plugins) so the
// template needs no extra dependency. Messages are built in code: `databricks apps init` renders
// template files with Go templates, so ESLint's double-brace message placeholders would be parsed
// as template actions.

function propertyName(node) {
  if (node.type !== 'MemberExpression') return null;
  if (!node.computed && node.property.type === 'Identifier') return node.property.name;
  if (node.property.type === 'Literal' && typeof node.property.value === 'string') return node.property.value;
  return null;
}

function keyName(property) {
  if (property.type !== 'Property') return null;
  if (!property.computed && property.key.type === 'Identifier') return property.key.name;
  if (property.key.type === 'Literal' && typeof property.key.value === 'string') return property.key.value;
  return null;
}

const PALETTE = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const PALETTE_CLASS = new RegExp(
  '^(?:[\\w-]+:)*!?(?:bg|text|border(?:-[xytrblse])?|ring|ring-offset|fill|stroke|from|via|to|outline|divide|decoration|accent|caret|shadow|placeholder)-' +
    '(?:(?:' + PALETTE + ')-\\d{2,3}|black|white)(?:\\/\\d+)?$',
);
const ARBITRARY_COLOR_CLASS = /^(?:[\w-]+:)*!?[\w-]+-\[(?:#|rgba?\(|hsla?\(|oklch\(|color:)/;
const COLOR_VALUE = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$|\b(?:rgba?|hsla?|oklch|oklab)\(/i;
// Names of props, style keys, and variables that hold colors. A hex string anywhere else, such as `href="#abc"`
// or an ID, isn't a color.
const COLOR_NAME = /colou?r|palette|fill|stroke|background|border|shadow|outline|^style$|^className$/i;
const WRAPPERS = new Set(['JSXExpressionContainer', 'ArrayExpression', 'ConditionalExpression', 'LogicalExpression', 'TemplateLiteral']);

/** Whether a string literal is a style value: it sits, maybe in an array or condition, under a color-named prop, key, or variable. */
function inColorContext(node) {
  for (let n = node.parent; n; n = n.parent) {
    if (n.type === 'JSXAttribute') return n.name.type === 'JSXIdentifier' && COLOR_NAME.test(n.name.name);
    if (n.type === 'Property') return COLOR_NAME.test(keyName(n) ?? '');
    if (n.type === 'VariableDeclarator') return n.id.type === 'Identifier' && COLOR_NAME.test(n.id.name);
    if (!WRAPPERS.has(n.type)) return false;
  }
  return false;
}

const noHardcodedColors = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    const check = (node, text) => {
      if (text == null) return;
      if (COLOR_VALUE.test(text.trim()) && inColorContext(node)) {
        context.report({
          node,
          message:
            'Hardcoded color `' +
            text.trim() +
            '`. Use theme tokens so light and dark themes work: omit `colors` on AppKit charts, which already use the ' +
            "theme's chart palette, and style everything else with token classes.",
        });
        return;
      }
      const bad = text.split(/\s+/).filter((t) => PALETTE_CLASS.test(t) || ARBITRARY_COLOR_CLASS.test(t));
      if (bad.length)
        context.report({
          node,
          message:
            'Raw color class `' +
            bad.join(' ') +
            '`. Use theme token classes: bg-background, bg-card, bg-muted, bg-primary, text-foreground, text-muted-foreground, ' +
            'text-primary-foreground, text-destructive, text-success, text-warning, border-border.',
        });
    };
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked);
      },
    };
  },
};

const jsxName = (node) => (node.name.type === 'JSXIdentifier' ? node.name.name : null);
const jsxAttribute = (opening, name) => opening.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === name);

const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);

/** What `fn` returns when its body is that one expression; null otherwise, so the rule skips shapes it can't see whole. */
function returned(fn) {
  if (fn.body.type !== 'BlockStatement') return fn.body;
  const [statement, ...rest] = fn.body.body;
  return statement?.type === 'ReturnStatement' && rest.length === 0 ? (statement.argument ?? null) : null;
}

function topLevelFunctions(program) {
  const functions = new Map();
  for (const statement of program.body) {
    const node = statement.type === 'ExportNamedDeclaration' && statement.declaration ? statement.declaration : statement;
    if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, node);
    if (node.type !== 'VariableDeclaration') continue;
    for (const d of node.declarations) {
      if (d.id.type === 'Identifier' && FUNCTIONS.has(d.init?.type)) functions.set(d.id.name, d.init);
    }
  }
  return functions;
}

/**
 * [key, node] pairs of the object a DataTable `transform` returns per row, for `(rows) => rows.map((r) => ({ ... }))`
 * written inline or as a function in the same file. Null when the shape isn't static.
 */
function transformKeys(attribute, functions) {
  let fn = attribute?.value?.type === 'JSXExpressionContainer' ? attribute.value.expression : null;
  if (fn?.type === 'Identifier') fn = functions.get(fn.name) ?? null;
  if (!FUNCTIONS.has(fn?.type)) return null;
  const call = returned(fn);
  const mapper = call?.type === 'CallExpression' && propertyName(call.callee) === 'map' ? call.arguments[0] : null;
  if (!FUNCTIONS.has(mapper?.type)) return null;
  const row = returned(mapper);
  if (row?.type !== 'ObjectExpression') return null;
  const keys = row.properties.map((p) => [keyName(p), p]);
  return keys.every(([k]) => k !== null) ? keys : null;
}

const importedName = (specifier) =>
  specifier.imported.type === 'Identifier' ? specifier.imported.name : specifier.imported.value;

// ponytail: resolves a `transform` name to a top-level function by name, ignoring shadowing by a local of that name.
const datatableColumns = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    let functions = new Map();
    const tables = new Set();
    return {
      Program(node) {
        functions = topLevelFunctions(node);
      },
      ImportDeclaration(node) {
        if (!String(node.source.value).startsWith('@databricks/appkit-ui')) return;
        for (const s of node.specifiers) if (s.type === 'ImportSpecifier' && importedName(s) === 'DataTable') tables.add(s.local.name);
      },
      JSXOpeningElement(node) {
        if (!tables.has(jsxName(node))) return;
        const keys = transformKeys(jsxAttribute(node, 'transform'), functions);
        if (!keys) return;
        for (const [key, property] of keys) {
          if (!/^[A-Za-z_]\w*$/.test(key))
            context.report({
              node: property,
              message: 'DataTable column `' + key + '` is not a plain identifier, so DataTable drops it. Use camelCase or snake_case keys.',
            });
        }
        const filter = jsxAttribute(node, 'filterColumn');
        const value = filter?.value?.type === 'JSXExpressionContainer' ? filter.value.expression : filter?.value;
        const name = value?.type === 'Literal' && typeof value.value === 'string' ? value.value : null;
        if (name !== null && !keys.some(([k]) => k === name))
          context.report({
            node: filter,
            message: 'DataTable `filterColumn="' + name + '"` matches no column returned by `transform` (' + keys.map(([k]) => k).join(', ') + ').',
          });
      },
    };
  },
};

// ponytail: uppercase SQL keywords in template literals with `${}`, so prose like "Select ${n} items from the list"
// passes; lowercase SQL, and SQL joined with `+` or from arrays, slips through.
const SQL_TEXT = /\b(?:SELECT\b[\s\S]*\bFROM|INSERT\s+INTO|UPDATE\b[\s\S]*\bSET|DELETE\s+FROM)\b/;

const noDynamicSql = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    return {
      TemplateLiteral(node) {
        if (node.expressions.length && SQL_TEXT.test(node.quasis.map((q) => q.value.cooked ?? '').join(' ')))
          context.report({
            node,
            message:
              'SQL built with `${}` interpolation. Pass values as parameters: Lakebase `query("... WHERE id = $1", [id])`; ' +
              'warehouse SQL lives in `config/queries/*.sql` with `:param` placeholders and `sql.*` helpers.',
          });
      },
    };
  },
};

export default {
  meta: { name: 'appkit' },
  rules: {
    'no-hardcoded-colors': noHardcodedColors,
    'datatable-columns': datatableColumns,
    'no-dynamic-sql': noDynamicSql,
  },
};
