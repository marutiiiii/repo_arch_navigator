// Parse source with TypeScript's compiler API. Never execute repository code.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const root = path.resolve(input.root);
const allowed = new Set(input.files.map(f => path.resolve(f)));
const within = f => { const r = path.relative(root, path.resolve(f)); return !r.startsWith('..') && !path.isAbsolute(r); };
const host = {
  fileExists: f => allowed.has(path.resolve(f)),
  readFile: f => allowed.has(path.resolve(f)) ? fs.readFileSync(f, 'utf8') : undefined,
  directoryExists: f => within(f) && [...allowed].some(a => a.startsWith(path.resolve(f) + path.sep)),
  getCurrentDirectory: () => root,
  realpath: f => path.resolve(f),
};
function optionsFor(file) {
  let dir = path.dirname(file);
  while (within(dir)) {
    for (const name of ['tsconfig.json', 'jsconfig.json']) {
      const config = path.join(dir, name);
      if (allowed.has(config)) {
        const parsed = ts.parseConfigFileTextToJson(config, fs.readFileSync(config, 'utf8'));
        const opts = parsed.config?.compilerOptions || {};
        return {allowJs: true, jsx: ts.JsxEmit.Preserve, moduleResolution: ts.ModuleResolutionKind.NodeJs,
          baseUrl: path.resolve(dir, opts.baseUrl || '.'), paths: opts.paths || {}};
      }
    }
    if (dir === root) break;
    dir = path.dirname(dir);
  }
  return {allowJs: true, jsx: ts.JsxEmit.Preserve, moduleResolution: ts.ModuleResolutionKind.NodeJs};
}
const output = {};
for (const file of input.files.filter(f => /\.[cm]?[jt]sx?$/.test(f))) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const imports = [], definitions = [], refs = new Set(), warnings = [];
  const line = n => source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1;
  function addImport(node, spec, names = ['*'], kind = 'import') {
    if (!spec || !ts.isStringLiteralLike(spec)) { warnings.push({line: line(node), message: 'Dynamic module expression cannot be resolved statically.'}); return; }
    const options = optionsFor(file);
    const resolved = ts.resolveModuleName(spec.text, file, options, host).resolvedModule;
    const asset = path.resolve(path.dirname(file), spec.text);
    const target = resolved && allowed.has(path.resolve(resolved.resolvedFileName)) ? path.resolve(resolved.resolvedFileName) : spec.text.startsWith('.') && allowed.has(asset) ? asset : null;
    const alias = Object.keys(options.paths || {}).some(p => spec.text.startsWith(p.split('*')[0]));
    imports.push({specifier: spec.text, target,
      line: line(node), names, kind, status: target ? 'resolved' : (spec.text.startsWith('.') || spec.text.startsWith('/') || alias ? 'unresolved' : 'external')});
  }
  function visit(n) {
    if (ts.isImportDeclaration(n)) {
      const c = n.importClause, names = [];
      if (c?.name) names.push('default');
      if (c?.namedBindings) {
        if (ts.isNamespaceImport(c.namedBindings)) names.push('*');
        else c.namedBindings.elements.forEach(e => names.push((e.propertyName || e.name).text));
      }
      addImport(n, n.moduleSpecifier, names);
      return;
    }
    if (ts.isExportDeclaration(n) && n.moduleSpecifier) {
      addImport(n, n.moduleSpecifier, n.exportClause && ts.isNamedExports(n.exportClause) ? n.exportClause.elements.map(e => (e.propertyName || e.name).text) : ['*'], 're-export');
      return;
    }
    if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))) addImport(n, n.arguments[0]);
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const declaration = p.name === n && (ts.isDeclarationStatement(p) || ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p));
      if (!declaration) refs.add(n.text);
    }
    ts.forEachChild(n, visit);
  }
  for (const stmt of source.statements) {
    if (ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) {
      if (stmt.name) definitions.push({name: stmt.name.text, lineno: line(stmt), end_lineno: source.getLineAndCharacterOfPosition(stmt.end).line + 1,
        kind: ts.isClassDeclaration(stmt) ? 'class' : 'function', exported: !!stmt.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword),
        default: !!stmt.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)});
    } else if (ts.isVariableStatement(stmt) && stmt.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
      for (const d of stmt.declarationList.declarations) if (ts.isIdentifier(d.name)) definitions.push({name: d.name.text, lineno: line(stmt), end_lineno: source.getLineAndCharacterOfPosition(stmt.end).line + 1, kind: 'export', exported: true});
    }
  }
  visit(source);
  for (const d of source.parseDiagnostics) warnings.push({line: source.getLineAndCharacterOfPosition(d.start || 0).line + 1, message: ts.flattenDiagnosticMessageText(d.messageText, ' ')});
  output[file] = {imports, definitions, references: [...refs], warnings};
}
process.stdout.write(JSON.stringify(output));
