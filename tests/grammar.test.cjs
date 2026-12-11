const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, before } = require('node:test');
const textmate = require('vscode-textmate');
const oniguruma = require('vscode-oniguruma');
const root = path.resolve(__dirname, '..');
const grammars = new Map([
  ['source.neura', 'neura'], ['source.neurair', 'neurair'], ['source.nvra', 'nvra'],
]);
let registry;
before(async () => {
  const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
  await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
  registry = new textmate.Registry({
    onigLib: Promise.resolve({ createOnigScanner: x => new oniguruma.OnigScanner(x), createOnigString: x => new oniguruma.OnigString(x) }),
    loadGrammar: async scope => {
      if (!grammars.has(scope)) return null;
      const file = path.join(root, 'syntaxes', grammars.get(scope) + '.tmLanguage.json');
      return textmate.parseRawGrammar(fs.readFileSync(file, 'utf8'), file);
    },
  });
});
async function tokenize(source, scope = 'source.neura') {
  const grammar = await registry.loadGrammar(scope);
  let state = textmate.INITIAL;
  return source.split('\n').map(line => {
    const result = grammar.tokenizeLine(line, state); state = result.ruleStack;
    return result.tokens.map(t => ({ text: line.slice(t.startIndex, t.endIndex), scopes: t.scopes }));
  });
}
const hasScope = (tokens, text, scope) => tokens.some(t => t.text === text && t.scopes.some(s => s.startsWith(scope)));
test('all Neura grammars load and tokenize real listings', async () => {
  assert.ok((await tokenize('let Main = module (\n);'))[0].length);
  assert.ok((await tokenize('%3 function identity at "source.nra":1:1', 'source.neurair'))[0].length);
  assert.ok((await tokenize('nvr 1.0 profile 1\nfunction 0 parameters 1 result 2 frame [ 1 3 ]', 'source.nvra'))[0].length);
});
test('contextual words stay ordinary names outside language forms', async () => {
  for (const word of ['last', 'scope', 'spawn', 'select', 'get', 'set', 'value', 'defer', 'using', 'yield', 'iterator', 'record',
    'derive', 'field', 'variant', 'unless', 'with', 'nameof', 'extension', 'extensions', 'virtual', 'html', 'css', 'from']) {
    const [tokens] = await tokenize(`let ${word} = 1;`);
    assert.ok(hasScope(tokens, word, 'variable.other.readwrite.declaration.neura'), `${word} must be a binding`);
    assert.ok(!tokens.some(t => t.text === word && t.scopes.some(s => s.startsWith('keyword.'))), `${word} was reserved globally`);
  }
  const tokens = (await tokenize('last result = spawn compute();\nscope (group) {\nselect {\n  | get: balance;\n  | set: balance = value;\n}')).flat();
  assert.ok(hasScope(tokens, 'last', 'storage.type.binding.neura'));
  assert.ok(hasScope(tokens, 'spawn', 'keyword.control.spawn.neura'));
  assert.ok(hasScope(tokens, 'scope', 'keyword.control.scope.neura'));
  assert.ok(hasScope(tokens, 'select', 'keyword.control.select.neura'));
  assert.ok(hasScope(tokens, 'get', 'entity.name.function.accessor.neura'));
  assert.ok(hasScope(tokens, 'set', 'entity.name.function.accessor.neura'));
  assert.ok(hasScope(tokens, 'value', 'variable.other.readwrite.neura'));
});
test('generics, parameters, accessors, tags and Doxygen have distinct roles', async () => {
  const lines = await tokenize('/// @param[in] value A `value` to return.\n#NoDiscard\nlet identity = func<T>(value: T) -> T {\n    return value;\n};\nlet box: Box<int> = new;');
  assert.ok(hasScope(lines[0], '@param', 'storage.type.documentation.command.neura'));
  assert.ok(hasScope(lines[0], '[in]', 'storage.modifier.documentation.direction.neura'));
  assert.ok(hasScope(lines[0], 'value', 'variable.parameter.documentation.neura'));
  assert.ok(hasScope(lines[1], 'NoDiscard', 'entity.name.tag.neura'));
  assert.ok(hasScope(lines[2], 'identity', 'entity.name.function.neura'));
  assert.ok(hasScope(lines[2], 'T', 'entity.name.type.parameter.neura'));
  assert.ok(hasScope(lines[2], 'value', 'variable.parameter.neura'));
  assert.ok(hasScope(lines[5], 'Box', 'entity.name.type.neura'));
  assert.ok(hasScope(lines[5], 'int', 'support.type.primitive.neura'));
});
test('strings and character literals follow the 0.3.0 escapes; plain strings do not interpolate', async () => {
  const [tokens] = await tokenize(String.raw`let message = "a\n\t\"\\ \0\r\' \x41 \u{1F600} {value} \q";`);
  for (const escape of [String.raw`\n`, String.raw`\t`, String.raw`\"`, String.raw`\\`, String.raw`\0`, String.raw`\r`, String.raw`\'`, String.raw`\x41`, String.raw`\u{1F600}`]) {
    assert.ok(hasScope(tokens, escape, 'constant.character.escape.neura'), escape);
  }
  assert.ok(hasScope(tokens, String.raw`\q`, 'invalid.illegal.escape.neura'));
  assert.ok(tokens.filter(t => t.text.includes('{value}')).every(t => t.scopes.includes('string.quoted.double.neura')));
  assert.ok(!tokens.some(t => t.scopes.some(s => s.startsWith('meta.interpolation'))), 'a plain string has no holes');
  const [chars] = await tokenize(String.raw`let c = ['A', '\n', '\'', '\xFF', '\u{E9}'];`);
  assert.ok(hasScope(chars, 'A', 'constant.character.neura'));
  for (const escape of [String.raw`\n`, String.raw`\'`, String.raw`\xFF`, String.raw`\u{E9}`]) assert.ok(hasScope(chars, escape, 'constant.character.escape.neura'), escape);
  assert.ok(!chars.some(t => t.scopes.some(s => s.startsWith('string.'))), 'character literals are not strings');
  assert.ok(!(await tokenize("let s = 'too long';"))[0].some(t => t.scopes.some(s => s.startsWith('constant.character.neura'))), 'only one-byte character literals');
  assert.ok(!(await tokenize('/* ordinary slash/star tokens */'))[0].some(t => t.scopes.some(s => s.startsWith('comment.'))));
  const lines = await tokenize('let s = "never closed\nlet next = 1;');
  assert.ok(hasScope(lines[1], 'next', 'variable.other.readwrite.declaration.neura'), 'an unterminated string ends at its line');
});
test('interpolated strings scope holes, specifications, nested holes and doubled braces', async () => {
  const [tokens] = await tokenize('let text = $"{name}: {count:>4} items, {{braces}}, {value:>{width}} {(if (ok) 1 else 2)}";');
  assert.ok(hasScope(tokens, '$', 'string.interpolated.neura'));
  assert.ok(tokens.some(t => t.text === 'name' && t.scopes.includes('meta.interpolation.neura') && t.scopes.includes('variable.other.readwrite.neura')));
  assert.ok(hasScope(tokens, '>4', 'constant.other.format-specification.neura'));
  assert.ok(hasScope(tokens, '{{', 'constant.character.escape.brace.neura'));
  assert.ok(hasScope(tokens, '}}', 'constant.character.escape.brace.neura'));
  assert.ok(tokens.some(t => t.text === 'width' && t.scopes.filter(s => s === 'meta.interpolation.neura').length === 2), 'nested width hole');
  assert.ok(hasScope(tokens, 'else', 'keyword.control.neura'), 'a parenthesized if expression stays an expression');
  assert.ok(hasScope(tokens, ';', 'punctuation.terminator.statement.neura'), 'the literal closes before the terminator');
  const lines = await tokenize('let open = $"{name\nlet next = 1;');
  assert.ok(hasScope(lines[1], 'next', 'variable.other.readwrite.declaration.neura'), 'an unclosed hole ends with its line');
});
test('numeric syntax is decimal and exponential, with digit separators and width suffixes', async () => {
  const [tokens] = await tokenize("let values = [42, 1.5, 2e-4, 120'000'000, 10u8, 1.5f32, 64s16, 3bf16, 0xff, 10px];");
  assert.ok(hasScope(tokens, '42', 'constant.numeric.integer.decimal.neura'));
  assert.ok(hasScope(tokens, '1.5', 'constant.numeric.float.neura'));
  assert.ok(hasScope(tokens, '2e-4', 'constant.numeric.float.neura'));
  assert.ok(hasScope(tokens, "120'000'000", 'constant.numeric.integer.decimal.neura'));
  for (const suffix of ['u8', 'f32', 's16', 'bf16']) assert.ok(hasScope(tokens, suffix, 'storage.type.numeric.suffix.neura'), suffix);
  assert.ok(hasScope(tokens, '10', 'constant.numeric.integer.decimal.neura'));
  assert.ok(hasScope(tokens, '0xff', 'invalid.illegal.numeric.neura'), 'only decimal literals');
  assert.ok(hasScope(tokens, '10px', 'invalid.illegal.numeric.neura'), 'a suffix outside the table');
  assert.ok(!tokens.some(t => t.text === '120' || t.text === "120'"), 'a separator stays inside its literal');
});
const all = lines => lines.flat();
test('NeuraIR 1.11-1.15 and NVR 1.8-1.9 listings scope their new operations', async () => {
  const [ir] = await tokenize('      any_pack : any at "a.nra":1:1 cleanup pending yield concat_text retain_cell_storage conformance_call type_of', 'source.neurair');
  for (const op of ['any_pack', 'cleanup', 'pending', 'yield', 'concat_text', 'retain_cell_storage', 'conformance_call', 'type_of']) assert.ok(hasScope(ir, op, 'keyword.control.neurair'), op);
  assert.ok(hasScope(ir, 'any', 'support.type.primitive.neurair'));
  const [asm] = await tokenize('hook-enter read-tag concat-text append-run kernel retain-cell-storage register-soft-cell text-from-utf8 write-component constant 42 type 0 bytes 6f74686572 ; "other"', 'source.nvra');
  for (const op of ['hook-enter', 'read-tag', 'concat-text', 'append-run', 'kernel', 'retain-cell-storage', 'register-soft-cell', 'text-from-utf8', 'write-component']) assert.ok(hasScope(asm, op, 'entity.name.function.nvra'), op);
  assert.ok(hasScope(asm, '6f74686572', 'constant.numeric.hex.nvra'));
});
test('typeof and nameof are operators (nameof only when called); not, and and is not are retired', async () => {
  const [tokens] = await tokenize('if (!ready && shape !is Circle) { let n = nameof(Shape.area); let t = typeof(value); }');
  assert.ok(hasScope(tokens, '!is', 'keyword.operator.word.neura'));
  assert.ok(hasScope(tokens, 'typeof', 'keyword.operator.expression.typeof.neura'));
  assert.ok(hasScope(tokens, 'nameof', 'keyword.operator.expression.nameof.neura'));
  assert.ok(!hasScope((await tokenize('let x = nameof;'))[0], 'nameof', 'keyword.'));
  const [retired] = await tokenize('if (not ready and shape is not Circle) { }');
  assert.equal(retired.filter(t => ['not', 'and'].includes(t.text) && t.scopes.includes('invalid.deprecated.operator.neura')).length, 3, 'not, and, is not are retired spellings');
  assert.ok(!retired.some(t => t.text === 'not' && t.scopes.some(s => s.startsWith('keyword.'))));
});
test('grouped, defaulted, variadic, tagged and untyped lambda parameters; the => set constructor is retired', async () => {
  const [grouped] = await tokenize('let f = func(x, y: float64, label: string = "a, b", .Unused items: ...string) -> void {};');
  for (const name of ['x', 'y', 'label', 'items']) assert.ok(hasScope(grouped, name, 'variable.parameter.neura'), name);
  assert.ok(hasScope(grouped, 'float64', 'support.type.primitive.neura'));
  assert.ok(hasScope(grouped, '=', 'keyword.operator.assignment.default.neura'));
  assert.ok(hasScope(grouped, '"', 'string.quoted.double.neura'), 'a default is an expression');
  assert.ok(hasScope(grouped, '...', 'keyword.operator.variadic.neura'));
  assert.ok(hasScope(grouped, 'Unused', 'entity.name.tag.neura'));
  const [generic] = await tokenize('let map = func<T, U>(values: Map<T, U>, transform: func(T) -> U) -> U {};');
  assert.ok(hasScope(generic, 'values', 'variable.parameter.neura'));
  assert.ok(hasScope(generic, 'transform', 'variable.parameter.neura'));
  assert.ok(!generic.some(t => ['T', 'U'].includes(t.text) && t.scopes.includes('variable.parameter.neura')), 'types inside parameter types stay types');
  const [lambda] = await tokenize('let add: func(int, int) -> int = func(a, b) => a + b;');
  assert.ok(hasScope(lambda, 'a', 'variable.parameter.neura'));
  assert.ok(!lambda.some(t => t.text === 'int' && t.scopes.includes('variable.parameter.neura')), 'a function type is not a parameter list');
  const [shorthand] = await tokenize('export let init = func(x, y: int) => set;');
  assert.ok(hasScope(shorthand, 'set', 'invalid.deprecated.constructor-shorthand.neura'), 'E0296');
  assert.ok(hasScope(shorthand, 'x', 'variable.parameter.neura'));
});
test('named arguments and field labels are labels; the conditional operator is retired', async () => {
  const [call] = await tokenize('schedule("backup", urgent: true, retries: 3);');
  assert.ok(hasScope(call, 'urgent', 'variable.parameter.label.neura'));
  assert.ok(hasScope(call, 'retries', 'variable.parameter.label.neura'));
  assert.ok(!call.some(t => t.scopes.includes('keyword.operator.conditional.neura')));
  const [generic] = await tokenize('let x = make<int>(count: 3);');
  assert.ok(hasScope(generic, 'count', 'variable.parameter.label.neura'), 'a generic call is not a parameter list');
  assert.ok(!generic.some(t => t.scopes.includes('meta.function.parameters.neura')));
  const [copy] = await tokenize('let m = with(user) { name: "Grace", id: 3 };');
  assert.ok(hasScope(copy, 'name', 'variable.parameter.label.neura'));
  assert.ok(hasScope(copy, 'id', 'variable.parameter.label.neura'));
  const [choice] = await tokenize('let c = f(if (ok) a else b);');
  assert.ok(!choice.some(t => t.scopes.some(s => s.includes('conditional'))), 'the if expression has no operator');
  const [ternary] = await tokenize('let c = f(ok ? a : b);');
  assert.ok(hasScope(ternary, '?', 'invalid.deprecated.operator.conditional.neura'), 'c ? a : b is E0278');
  const [arm] = await tokenize('let n = match (value) { text: string => 0, _ => 1 };');
  assert.ok(!hasScope(arm, 'text', 'variable.parameter.label.neura'), 'a type pattern binding is not a label');
  assert.ok(hasScope(arm, 'text', 'variable.other.readwrite.declaration.neura'));
  const [old] = await tokenize('let m = new with(user) { name: "Grace" };');
  assert.ok(hasScope(old, 'new', 'invalid.deprecated.new.neura'), 'new with is E0283');
});
test('records, copies, properties, virtual accessors, override members and static requirements', async () => {
  const lines = await tokenize([
    'let User = record (id: int64, name: string);',
    'let copy = with(user) { name: "Grace" };',
    'let Named = interface (',
    '    let name: string;',
    '        | get;',
    '        | set;',
    '    static let zero = func() -> T;',
    ');',
    'let Shape = class (',
    '    export let label: string = "";',
    '        | virtual get: label;',
    '    export override let label: string;',
    '        | override get: "circle of " + label;',
    ');',
    'let Old = class (',
    '    export let.override label: string;',
    '        | get.virtual: label;',
    ');',
  ].join('\n'));
  assert.ok(hasScope(lines[0], 'User', 'entity.name.type.class.neura'));
  assert.ok(hasScope(lines[0], 'record', 'storage.type.record.neura'));
  assert.ok(hasScope(lines[0], 'id', 'variable.parameter.neura'));
  assert.ok(hasScope(lines[1], 'with', 'keyword.other.with.neura'));
  assert.ok(hasScope(lines[4], 'get', 'entity.name.function.accessor.neura'));
  assert.ok(hasScope(lines[5], 'set', 'entity.name.function.accessor.neura'));
  assert.ok(hasScope(lines[6], 'static', 'storage.modifier.neura'));
  assert.ok(hasScope(lines[6], 'zero', 'entity.name.function.neura'));
  assert.ok(hasScope(lines[10], 'virtual', 'storage.modifier.accessor.neura'));
  assert.ok(hasScope(lines[11], 'override', 'storage.modifier.neura'));
  assert.ok(hasScope(lines[11], 'label', 'variable.other.readwrite.declaration.neura'));
  assert.ok(hasScope(lines[12], 'override', 'storage.modifier.accessor.neura'));
  assert.ok(hasScope(lines[15], '.override', 'invalid.deprecated.modifier.neura'), 'let.override is E0273');
  assert.ok(hasScope(lines[16], 'virtual', 'invalid.deprecated.modifier.neura'), 'get.virtual is E0273');
});
test('derive, extension sets and static scope; the import: expression and dotted extension modifiers are retired', async () => {
  const lines = await tokenize([
    'let UserJson = derive json.Codec<User> {',
    '    field User.name: "display_name";',
    '    variant Mode.Slow: "slow";',
    '};',
    'import extensions from App.Words;',
    'export extension const shout = func(text: string, marks: int = 1) -> string => text;',
    'let Session = class (',
    '    export let name: string = "";',
    '        | get: instance;',
    ');',
    'static scope {',
    '}',
    'let.extensions text = import:Std.Text;',
    'export let.extension old = func(text: string) -> string => text;',
  ].join('\n'));
  assert.ok(hasScope(lines[0], 'UserJson', 'entity.name.namespace.neura'));
  assert.ok(hasScope(lines[0], 'derive', 'keyword.other.derive.neura'));
  assert.ok(hasScope(lines[0], 'User', 'entity.name.type.argument.neura'));
  assert.ok(hasScope(lines[1], 'field', 'keyword.other.derive.mapping.neura'));
  assert.ok(hasScope(lines[2], 'variant', 'keyword.other.derive.mapping.neura'));
  assert.ok(hasScope(lines[4], 'import', 'storage.type.neura'));
  assert.ok(hasScope(lines[4], 'extensions', 'keyword.other.import.extensions.neura'));
  assert.ok(hasScope(lines[4], 'from', 'keyword.other.from.neura'));
  assert.ok(hasScope(lines[5], 'extension', 'storage.modifier.neura'));
  assert.ok(hasScope(lines[5], 'shout', 'entity.name.function.neura'));
  assert.ok(hasScope(lines[8], 'get', 'entity.name.function.accessor.neura'));
  assert.ok(hasScope(lines[8], 'instance', 'variable.language.neura'));
  assert.ok(hasScope(lines[10], 'static', 'storage.modifier.neura'));
  assert.ok(hasScope(lines[10], 'scope', 'keyword.control.scope.neura'));
  assert.ok(hasScope(lines[12], '.extensions', 'invalid.deprecated.modifier.neura'), 'let.extensions is E0273');
  assert.ok(hasScope(lines[12], ':', 'invalid.deprecated.import.neura'), 'import: is E0275');
  assert.ok(hasScope(lines[13], '.extension', 'invalid.deprecated.modifier.neura'));
});
test('match, any, optional access, coalescing, propagation, !== and ranges; match.is is retired', async () => {
  const [tokens] = await tokenize('let r = match (value) { name: string if name != "" => a?.b ?? c?.m(x), nil => f()?, _ => 0 } !== nil;');
  assert.ok(tokens.some(t => t.text === 'match' && t.scopes.includes('keyword.control.neura')), 'match');
  assert.ok(!tokens.some(t => t.scopes.some(s => s.startsWith('invalid.'))));
  assert.ok(hasScope(tokens, 'name', 'variable.other.readwrite.declaration.neura'), 'a type pattern binds its name');
  assert.ok(hasScope(tokens, 'string', 'support.type.primitive.neura'));
  const [retired] = await tokenize('let r = match.is (value) { _ => 0 };');
  assert.ok(hasScope(retired, 'is', 'invalid.deprecated.match-is.neura'), 'match.is is E0299');
  assert.ok(hasScope(tokens, '?.', 'punctuation.accessor.optional.neura'));
  assert.ok(hasScope(tokens, 'b', 'variable.other.property.neura'));
  assert.ok(hasScope(tokens, 'm', 'entity.name.function.member.neura'));
  assert.ok(hasScope(tokens, '??', 'keyword.operator.coalescing.neura'));
  assert.ok(hasScope(tokens, '?', 'keyword.operator.propagation.neura'));
  assert.ok(hasScope(tokens, '!==', 'keyword.operator.identity.neura'));
  assert.ok(hasScope((await tokenize('let held: any = 3;'))[0], 'any', 'support.type.primitive.neura'));
  const [range] = await tokenize('for (let i in 0 ..= count : 2) { let r = {0 .. 5}; }');
  assert.equal(range.filter(t => t.text === '..=' && t.scopes.includes('keyword.operator.range.neura')).length, 1);
  assert.ok(hasScope(range, '..', 'keyword.operator.range.neura'));
});
test('defer, using, generators, yield and return unless; the old using and trailing unless forms are retired', async () => {
  const lines = await tokenize([
    'let squares = iterator(count: int32) -> int32 {',
    '    defer audit.end_section("import");',
    '    using (const source = files.open(path)?) {',
    '        yield count * count;',
    '    }',
    '    return new iterator() -> int { yield 1; };',
    '    return unless (guard) value;',
    '    return value unless guard;',
    '    using (source = files.open(path)?) { }',
    '};',
  ].join('\n'));
  assert.ok(hasScope(lines[0], 'squares', 'entity.name.function.neura'));
  assert.ok(hasScope(lines[0], 'iterator', 'storage.type.iterator.neura'));
  assert.ok(hasScope(lines[0], 'count', 'variable.parameter.neura'));
  assert.ok(hasScope(lines[1], 'defer', 'keyword.control.defer.neura'));
  assert.ok(hasScope(lines[2], 'using', 'keyword.control.using.neura'));
  assert.ok(hasScope(lines[3], 'yield', 'keyword.control.yield.neura'));
  assert.ok(hasScope(lines[5], 'iterator', 'storage.type.iterator.neura'));
  assert.ok(hasScope(lines[6], 'unless', 'keyword.control.conditional.unless.neura'));
  assert.ok(hasScope(lines[6], 'return', 'keyword.control.neura'));
  assert.ok(hasScope(lines[7], 'unless', 'invalid.deprecated.unless.neura'), 'return v unless g is E0280');
  assert.ok(hasScope(lines[8], 'using', 'invalid.deprecated.using.neura'), 'using (name = v) is E0282');
  const [call] = await tokenize('let x = defer(1) + using(2) + yield(3);');
  assert.ok(!call.some(t => t.scopes.some(s => /keyword\.control\.(?:defer|using|yield)/.test(s))), 'calls of functions named like the contextual words');
});
test('tag groups stay on one line with their arguments', async () => {
  const lines = await tokenize('#[Inline(always: true), Since("0.2.0")]\nlet f = func() {};');
  assert.ok(hasScope(lines[0], 'Inline', 'entity.name.tag.neura'));
  assert.ok(hasScope(lines[0], 'Since', 'entity.name.tag.neura'));
  assert.ok(hasScope(lines[0], 'always', 'variable.parameter.label.neura'));
  assert.ok(hasScope(lines[0], 'true', 'constant.language.boolean.neura'));
  assert.ok(hasScope(lines[0], ']', 'punctuation.section.annotation.end.neura'));
  assert.ok(hasScope(lines[1], 'f', 'entity.name.function.neura'));
});
test('html forms embed HTML with Neura holes and control blocks; css forms embed CSS', async () => {
  const lines = await tokenize([
    'let part_row = html(name: string, count: int32) {',
    '    <li class="part" title=\'it}s\'>',
    "        <span>Don't {name} &amp; it</span>",
    '        <!-- a } comment -->',
    '        @if (count < 5) {',
    '            <strong>Low</strong>',
    '        } @else {',
    '            <button on:click={restock}>Restock</button>',
    '        }',
    '    </li>',
    '};',
    'const PartStyles = css {',
    '    .part-list { color: var(--warning, #a40); background: url(a.png); }',
    '    /* it\'s } */',
    '};',
    'let Local = css.module from "./parts.module.css";',
    'let row = html(name: string) from "./part-row.html";',
    'let after = 1;',
  ].join('\n'));
  assert.ok(hasScope(lines[0], 'part_row', 'entity.name.function.neura'));
  assert.ok(hasScope(lines[0], 'html', 'storage.type.html.neura'));
  assert.ok(hasScope(lines[0], 'name', 'variable.parameter.neura'));
  assert.ok(hasScope(lines[1], 'li', 'entity.name.tag.html'));
  assert.ok(hasScope(lines[1], 'class', 'entity.other.attribute-name.html'));
  assert.ok(hasScope(lines[1], 'it}s', 'string.quoted.single.html'), 'a brace in a quoted attribute does not close the form');
  assert.ok(lines[2].some(t => t.text.startsWith("Don't") && t.scopes.includes('meta.embedded.block.html') && !t.scopes.some(s => s.startsWith('string'))), 'an apostrophe in text opens nothing');
  assert.ok(lines[2].some(t => t.text === 'name' && t.scopes.includes('meta.interpolation.neura')));
  assert.ok(hasScope(lines[2], '&amp;', 'constant.character.entity.html'));
  assert.ok(hasScope(lines[3], ' a } comment ', 'comment.block.html'));
  assert.ok(hasScope(lines[4], 'if', 'keyword.control.template.neura'));
  assert.ok(hasScope(lines[4], 'count', 'variable.other.readwrite.neura'));
  assert.ok(hasScope(lines[6], 'else', 'keyword.control.template.neura'));
  assert.ok(hasScope(lines[7], 'on', 'keyword.other.directive.neura'));
  assert.ok(lines[7].some(t => t.text === 'restock' && t.scopes.includes('meta.interpolation.neura')));
  assert.ok(hasScope(lines[10], '}', 'punctuation.section.embedded.end.neura'));
  assert.ok(hasScope(lines[11], 'css', 'storage.type.css.neura'));
  assert.ok(hasScope(lines[12], '.part-list', 'entity.other.attribute-name.class.css'));
  assert.ok(hasScope(lines[12], 'color', 'support.type.property-name.css'));
  assert.ok(hasScope(lines[12], '#a40', 'constant.other.color.rgb-value.hex.css'));
  assert.ok(hasScope(lines[12], 'a.png', 'variable.parameter.url.css'));
  assert.ok(lines[12].every(t => t.scopes.includes('meta.embedded.block.css')));
  assert.ok(hasScope(lines[13], " it's } ", 'comment.block.css'));
  assert.ok(hasScope(lines[14], '}', 'punctuation.section.embedded.end.neura'));
  assert.ok(hasScope(lines[15], 'module', 'storage.modifier.css.neura'));
  assert.ok(hasScope(lines[15], 'from', 'keyword.other.from.neura'));
  assert.ok(hasScope(lines[16], 'from', 'keyword.other.from.neura'));
  assert.ok(hasScope(lines[17], 'after', 'variable.other.readwrite.declaration.neura'), 'forms close and later code is ordinary Neura');
  assert.ok(!all(lines).some(t => t.scopes.some(s => s.startsWith('invalid.'))));
});
test('html and css stay ordinary names outside their forms', async () => {
  const [tokens] = await tokenize('let page = render.html(view); let css = sheet.css; let x = html;');
  assert.ok(!tokens.some(t => t.scopes.some(s => s.startsWith('meta.embedded'))));
  assert.ok(!hasScope(tokens, 'html', 'storage.type.html.neura'));
});

// The 0.3.1 fixtures are whole programs under tests/fixtures/grammar. Each passes `neura check` of the 0.3.1 compiler
// (see the README of that directory's commit message for the exceptions); the tests assert scopes, not just that they parse.
const fixtureDirectory = path.join(root, 'tests', 'fixtures', 'grammar');
async function fixture(name) {
  const text = fs.readFileSync(path.join(fixtureDirectory, name + '.nra'), 'utf8');
  const lines = await tokenize(text);
  const source = text.split('\n');
  const at = needle => {
    const index = source.findIndex(line => line.includes(needle));
    assert.ok(index >= 0, `fixture ${name} has no line with ${needle}`);
    return lines[index];
  };
  return { lines, at, all: lines.flat() };
}
const scoped = (tokens, text, scope) => assert.ok(hasScope(tokens, text, scope), `${JSON.stringify(text)} should be ${scope}`);
const unscoped = (tokens, text, prefix) => assert.ok(!tokens.some(t => t.text === text && t.scopes.some(s => s.startsWith(prefix))), `${JSON.stringify(text)} must not be ${prefix}`);
test('every 0.3.1 fixture tokenizes with no invalid or retired-form scope', async () => {
  const names = fs.readdirSync(fixtureDirectory).filter(name => name.endsWith('.nra')).map(name => name.replace(/\.nra$/, ''));
  assert.ok(names.length >= 15);
  for (const name of names) {
    const { all } = await fixture(name);
    const bad = all.find(t => t.scopes.some(s => s.startsWith('invalid.')));
    assert.ok(!bad, `${name}: ${bad && bad.text} is ${bad && bad.scopes.find(s => s.startsWith('invalid.'))}`);
  }
});
test('declarations: modifier words, multiple declarations and multiple assignment', async () => {
  const f = await fixture('declarations');
  scoped(f.at('sealed let Square'), 'sealed', 'storage.modifier.neura');
  scoped(f.at('sealed let Square'), 'Square', 'entity.name.type.class.neura');
  scoped(f.at('sealed let Square'), 'Shape', 'entity.name.type.neura');
  for (const word of ['export', 'override']) scoped(f.at('export override let area'), word, 'storage.modifier.neura');
  scoped(f.at('synchronized let Tally'), 'synchronized', 'storage.modifier.neura');
  const multiple = f.at('let a, b = 1, 2');
  for (const name of ['a', 'b']) scoped(multiple, name, 'variable.other.readwrite.declaration.neura');
  const typed = f.at('let id: int64, name: string');
  for (const name of ['id', 'name']) scoped(typed, name, 'variable.other.readwrite.declaration.neura');
  scoped(typed, 'string', 'support.type.primitive.neura');
  assert.ok(!typed.some(t => t.text === 'name' && t.scopes.some(s => s.startsWith('entity.name.type') || s.startsWith('variable.parameter.label'))), 'a later name is a binding, not a type or label');
  const deferred = f.at('last low, high: int');
  scoped(deferred, 'high', 'variable.other.readwrite.declaration.neura');
  const assign = f.at('low, high = half');
  scoped(assign, 'low', 'variable.other.readwrite.neura');
  unscoped(assign, 'low', 'variable.other.readwrite.declaration');
  scoped(assign, '=', 'keyword.operator.assignment.neura');
  const loop = (await tokenize('for (let i, j = 0, n - 1; i < j; i, j = i + 1, j - 1) { }'))[0];
  scoped(loop, 'j', 'variable.other.readwrite.declaration.neura');
  // reserved words used as members stay names
  const [members] = await tokenize('let n = items.last() + path.extension() + source.iterator() + p.with(f) + p.loop;');
  for (const word of ['last', 'extension', 'iterator', 'with', 'loop']) assert.ok(!members.some(t => t.text === word && t.scopes.some(s => s.startsWith('keyword.') || s.startsWith('storage.'))), `${word} after a dot is a member`);
});
test('records: components, implements, anonymous records, copies, mut methods and &R parameters', async () => {
  const f = await fixture('records');
  scoped(f.at('const Point = record'), 'record', 'storage.type.record.neura');
  scoped(f.at('const Point = record'), 'y', 'variable.parameter.neura');
  scoped(f.at('const Point = record'), '=', 'keyword.operator.assignment.default.neura');
  scoped(f.at('const Path = record'), 'implements', 'storage.modifier.neura');
  scoped(f.at('const Path = record'), 'Measured', 'entity.name.type.interface.neura');
  const mover = f.at('const Mover = record');
  scoped(mover, 'let', 'storage.type.binding.neura');
  scoped(mover, 'x', 'variable.parameter.neura');
  const mut = f.at('export mut const translate');
  scoped(mut, 'mut', 'storage.modifier.neura');
  scoped(mut, 'translate', 'entity.name.function.neura');
  const anonymous = f.at('const make = func');
  assert.equal(anonymous.filter(t => t.text === 'record' && t.scopes.includes('storage.type.record.neura')).length, 2, 'the record type and the record value');
  scoped(anonymous, 'y', 'variable.parameter.label.neura');
  scoped(f.at('let q = with(p)'), 'with', 'keyword.other.with.neura');
  scoped(f.at('let q = with(p)'), 'x', 'variable.parameter.label.neura');
  const borrow = f.at('const nudge = func');
  scoped(borrow, '&', 'keyword.operator.reference.neura');
  scoped(borrow, 'Mover', 'entity.name.type.neura');
  const call = f.at('nudge(&m)');
  scoped(call, '&', 'keyword.operator.reference.neura');
  scoped(call, 'm', 'variable.other.readwrite.neura');
});
test('classes: headers, implements lists, base classes, virtual and override accessors, singletons', async () => {
  const f = await fixture('classes');
  const header = f.at('export let Session = class');
  scoped(header, 'id', 'variable.parameter.neura');
  scoped(header, 'user', 'variable.parameter.neura');
  scoped(header, 'export', 'storage.modifier.neura');
  scoped(header, 'let', 'storage.type.binding.neura');
  scoped(header, 'int64', 'support.type.primitive.neura');
  scoped(header, 'implements', 'storage.modifier.neura');
  scoped(header, 'Named', 'entity.name.type.interface.neura');
  unscoped(header, 'Named', 'entity.name.function');
  const point = f.at('let Point = class');
  for (const name of ['x', 'y']) scoped(point, name, 'variable.parameter.neura');
  const several = f.at('let Both = class');
  for (const name of ['Named', 'Other']) scoped(several, name, 'entity.name.type.interface.neura');
  const derived = f.at('let Derived = class');
  scoped(derived, 'Derived', 'entity.name.type.class.neura');
  scoped(derived, 'Base', 'entity.name.type.neura');
  scoped(f.at('| virtual get: label'), 'virtual', 'storage.modifier.accessor.neura');
  scoped(f.at('| virtual get: label'), 'get', 'entity.name.function.accessor.neura');
  scoped(f.at('| override get: label'), 'override', 'storage.modifier.accessor.neura');
  scoped(f.at('export override let label'), 'override', 'storage.modifier.neura');
  scoped(f.at('| set: balance = value'), 'set', 'entity.name.function.accessor.neura');
  scoped(f.at('export const counter = singleton'), 'counter', 'entity.name.type.class.neura');
  scoped(f.at('export const counter = singleton'), 'singleton', 'storage.type.neura');
  // a class body with `;` is not a header
  const body = f.at('export last owner: string;');
  scoped(body, 'owner', 'variable.other.readwrite.declaration.neura');
  const [spaced] = await tokenize('let Box = class ( export let size: int = 0; export let note: string? = nil; );');
  scoped(spaced, 'size', 'variable.other.readwrite.declaration.neura');
  scoped(spaced, '?', 'keyword.operator.optional.neura');
});
test('match: type, record, nil, literal and wildcard patterns; is with a binding and !is', async () => {
  const f = await fixture('match');
  scoped(f.at('const leftmost'), 'match', 'keyword.control.neura');
  const typed = f.at('circle: Circle if');
  scoped(typed, 'circle', 'variable.other.readwrite.declaration.neura');
  scoped(typed, ':', 'punctuation.separator.type.neura');
  scoped(typed, 'Circle', 'entity.name.type.neura');
  scoped(typed, 'if', 'keyword.control.neura');
  unscoped(typed, 'circle', 'variable.parameter.label');
  scoped(f.at('other: Shape =>'), 'Shape', 'entity.name.type.neura');
  scoped(f.at('nil => 0'), 'nil', 'constant.language.nil.neura');
  const wildcard = f.at('_: string =>');
  scoped(wildcard, '_', 'variable.language.discard.neura');
  scoped(wildcard, 'string', 'support.type.primitive.neura');
  scoped(f.at('n: int32 =>'), 'int32', 'support.type.primitive.neura');
  const named = f.at('record { x: 0, y } =>');
  scoped(named, 'record', 'storage.type.record.neura');
  scoped(named, 'x', 'variable.parameter.label.neura');
  scoped(f.at('Point { x: 0, y: 0 }'), 'x', 'variable.parameter.label.neura');
  scoped(f.at('(Light.Red, _) =>'), '_', 'variable.language.discard.neura');
  scoped(f.at('"stop" =>'), '=>', 'keyword.operator.arrow.neura');
  const binding = f.at('shape is circle: Circle &&');
  scoped(binding, 'is', 'keyword.operator.word.neura');
  scoped(binding, 'circle', 'variable.other.readwrite.declaration.neura');
  scoped(binding, 'Circle', 'entity.name.type.neura');
  scoped(binding, '&&', 'keyword.operator.logical.neura');
  const negated = f.at('shape !is Circle');
  scoped(negated, '!is', 'keyword.operator.word.neura');
  scoped(negated, 'is', 'keyword.operator.word.neura');
});
test('optionals: T?, T??, optional access, coalescing, propagation and casts to optionals', async () => {
  const f = await fixture('optionals');
  scoped(f.at('let Owner = class'), '?', 'keyword.operator.optional.neura');
  const parameter = f.at('const owner_name');
  assert.equal(parameter.filter(t => t.text === '?' && t.scopes.includes('keyword.operator.optional.neura')).length, 1);
  scoped(parameter, '?.', 'punctuation.accessor.optional.neura');
  scoped(parameter, '??', 'keyword.operator.coalescing.neura');
  scoped(f.at('const greeting'), '?', 'keyword.operator.optional.neura');
  scoped(f.at('let name = pet?.owner?.name?;'), '?', 'keyword.operator.propagation.neura');
  const layers = f.at('const layers = func');
  assert.equal(layers.filter(t => t.text === '?' && t.scopes.includes('keyword.operator.optional.neura')).length, 3, 'int?? and int?');
  scoped(f.at('let flat: int? = inner ?? nil'), '?', 'keyword.operator.optional.neura');
  scoped(f.at('let flat: int? = inner ?? nil'), '??', 'keyword.operator.coalescing.neura');
  const generic = f.at('let both: List<string?>');
  assert.equal(generic.filter(t => t.text === '?' && t.scopes.includes('keyword.operator.optional.neura')).length, 2);
  scoped(f.at('const cast'), '?', 'keyword.operator.optional.neura');
  const cast = f.at('value as int64?');
  scoped(cast, 'as', 'keyword.operator.word.neura');
  scoped(cast, '?', 'keyword.operator.optional.neura');
  scoped(cast, 'int64', 'support.type.primitive.neura');
  assert.ok(!f.all.some(t => t.text === '?' && t.scopes.includes('invalid.deprecated.operator.conditional.neura')));
});
test('literals: characters, byte literals, escapes, digit separators, suffixes and interpolation', async () => {
  const f = await fixture('literals');
  scoped(f.at("let c = 'A'"), 'A', 'constant.character.neura');
  for (const escape of [String.raw`\n`, String.raw`\'`, String.raw`\x7F`, String.raw`\u{E9}`]) scoped(f.at("let escaped"), escape, 'constant.character.escape.neura');
  scoped(f.at("let b = b'A'"), "b'A'", 'constant.character.byte.neura');
  const bytes = f.at("let bytes");
  for (const escape of [String.raw`\n`, String.raw`\x41`, String.raw`\'`, String.raw`\\`]) scoped(bytes, escape, 'constant.character.escape.neura');
  scoped(bytes, `b'"'`, 'constant.character.byte.neura');
  assert.ok(!bytes.some(t => t.scopes.some(s => s.startsWith('constant.character.neura'))), 'a byte literal is not a character literal');
  unscoped(bytes, 'b', 'variable');
  const [adjacent] = await tokenize("let a = ab'A'; let c = b 'A';");
  assert.ok(!adjacent.some(t => t.scopes.includes('constant.character.byte.neura')), 'b begins a byte literal only where it touches the quote');
  const [bad] = await tokenize(String.raw`let x = b'\u{41}'; let y = b'é'; let z = b'';`);
  assert.equal(bad.filter(t => t.scopes.includes('invalid.illegal.byte.neura')).length, 3, 'E0261 and E0260');
  scoped(f.at("let big = 120'000'000"), "120'000'000", 'constant.numeric.integer.decimal.neura');
  const sized = f.at("let sized");
  scoped(sized, "64'000", 'constant.numeric.integer.decimal.neura');
  for (const suffix of ['s32', 's16', 's8', 'u32']) scoped(sized, suffix, 'storage.type.numeric.suffix.neura');
  scoped(f.at('let ratio'), '13.885', 'constant.numeric.float.neura');
  scoped(f.at('let ratio'), "1'0.5", 'constant.numeric.float.neura');
  scoped(f.at('let half'), 'bf16', 'storage.type.numeric.suffix.neura');
  scoped(f.at('let message'), String.raw`\u{1F600}`, 'constant.character.escape.neura');
  const hole = f.at('let plain');
  scoped(hole, '$', 'string.interpolated.neura');
  scoped(hole, '>4', 'constant.other.format-specification.neura');
  scoped(hole, '{{', 'constant.character.escape.brace.neura');
  scoped(f.at('let choice'), 'if', 'keyword.control.neura');
});
test('generics and references: List<T>, Map<K, V>, &T types, &place arguments, and the retired [list] suffix', async () => {
  const f = await fixture('generics');
  const nested = f.at('let nested: List<List<string>>');
  assert.equal(nested.filter(t => t.text === '<' && t.scopes.includes('punctuation.definition.typearguments.begin.neura')).length, 2);
  scoped(nested, 'List', 'entity.name.type.neura');
  scoped(f.at('let typed = new List<int>'), 'List', 'entity.name.function.call.neura');
  const map = f.at('const tables = func');
  assert.equal(map.filter(t => t.text === 'Map' && t.scopes.includes('entity.name.type.neura')).length, 2);
  scoped(map, 'string', 'support.type.primitive.neura');
  scoped(f.at('const bounded = func<T: Printable, U>'), 'T', 'entity.name.type.parameter.neura');
  scoped(f.at('const bounded = func<T: Printable, U>'), 'Printable', 'entity.name.type.neura');
  scoped(f.at('const increment = func'), '&', 'keyword.operator.reference.neura');
  scoped(f.at('const swap = func'), 'b', 'variable.parameter.neura');
  const alias = f.at('let alias: &int = &count');
  assert.equal(alias.filter(t => t.text === '&' && t.scopes.includes('keyword.operator.reference.neura')).length, 2, 'the type and the place');
  for (const line of ['increment(&count)', 'increment(&alias)', 'swap(&count, &other)', 'bump(&items[0])']) {
    assert.ok(f.at(line).filter(t => t.text === '&').every(t => t.scopes.includes('keyword.operator.reference.neura')), line);
  }
  const [bitwise] = await tokenize('let m = a & b; let n = (a) & mask; let c = a && b; x &= y;');
  assert.ok(!bitwise.some(t => t.scopes.includes('keyword.operator.reference.neura')), 'a binary & is the bitwise operator');
  assert.ok(bitwise.filter(t => t.text === '&' && t.scopes.includes('keyword.operator.bitwise.neura')).length >= 2);
  const [suffix] = await tokenize('let xs: int[list] = new(); let ys: List<int>[] = [];');
  assert.ok(hasScope(suffix, '[list]', 'invalid.deprecated.suffix.neura'), 'T[list] is E0297');
  assert.ok(!(await tokenize('let ys: List<int>[] = [];'))[0].some(t => t.scopes.some(s => s.startsWith('invalid.'))));
  const [component] = await tokenize('swap(&p.x, &p.y);');
  assert.equal(component.filter(t => t.text === '&' && t.scopes.includes('keyword.operator.reference.neura')).length, 2, 'component borrows');
});
test('equality: ==, !=, === and !== are comparison and identity operators', async () => {
  const f = await fixture('equality');
  const line = f.at('const same = left === right');
  scoped(line, '===', 'keyword.operator.identity.neura');
  scoped(f.at('const different'), '!==', 'keyword.operator.identity.neura');
  const values = f.at('const values = func');
  for (const op of ['==', '!=', '<=']) scoped(values, op, 'keyword.operator.comparison.neura');
  assert.ok(!values.some(t => t.text === '==' && t.scopes.includes('keyword.operator.identity.neura')));
  scoped(f.at('const present'), '!=', 'keyword.operator.comparison.neura');
  scoped(f.at('const present'), '&&', 'keyword.operator.logical.neura');
  scoped(f.at('const present'), 'nil', 'constant.language.nil.neura');
});
test('concurrency: spawn, scope, select and synchronized', async () => {
  const f = await fixture('concurrency');
  scoped(f.at('select {'), 'select', 'keyword.control.select.neura');
  scoped(f.at('let first = inbox.receive()'), 'first', 'variable.other.readwrite.declaration.neura');
  scoped(f.at('const second = spare.receive()'), 'second', 'variable.other.constant.neura');
  scoped(f.at('_ => {'), '_', 'variable.language.discard.neura');
  scoped(f.at('scope (group) {'), 'scope', 'keyword.control.scope.neura');
  scoped(f.at('scope {'), 'scope', 'keyword.control.scope.neura');
  scoped(f.at('last a = spawn compute(21)'), 'spawn', 'keyword.control.spawn.neura');
  scoped(f.at('last a = spawn compute(21)'), 'compute', 'entity.name.function.call.neura');
  scoped(f.at('synchronized let Guarded'), 'synchronized', 'storage.modifier.neura');
  scoped(f.at('export synchronized let add'), 'synchronized', 'storage.modifier.neura');
  scoped(f.at('export synchronized let add'), 'add', 'entity.name.function.neura');
  const [names] = await tokenize('let n = pool.scope(1) + queue.select(2) + jobs.spawn(3); spawn(x); scope(name);');
  assert.ok(!names.some(t => t.scopes.some(s => /keyword\.control\.(?:scope|spawn|select)/.test(s))), 'members and calls keep their names');
});
test('imports: every statement form, with import: retired', async () => {
  const f = await fixture('imports');
  const plain = f.at('import Std.Io.Console;');
  scoped(plain, 'import', 'storage.type.neura');
  for (const name of ['Std', 'Io', 'Console']) scoped(plain, name, 'entity.name.namespace.neura');
  const alias = f.at('import Std.Time.Clock as clock');
  scoped(alias, 'as', 'keyword.operator.word.neura');
  scoped(alias, 'clock', 'entity.name.namespace.alias.neura');
  scoped(f.at('Duration as _;'), '_', 'entity.name.namespace.alias.neura');
  const star = f.at('import * from Std.Time.Duration');
  scoped(star, '*', 'keyword.operator.wildcard.neura');
  scoped(star, 'from', 'keyword.other.from.neura');
  const listed = f.at('import { of_seconds as seconds }');
  scoped(listed, 'of_seconds', 'variable.other.readwrite.neura');
  scoped(listed, 'seconds', 'entity.name.namespace.alias.neura');
  scoped(listed, 'from', 'keyword.other.from.neura');
  const ext = (await fixture('extensions')).at('import extensions from Words');
  scoped(ext, 'extensions', 'keyword.other.import.extensions.neura');
  scoped(ext, 'from', 'keyword.other.from.neura');
  scoped(ext, 'Words', 'entity.name.namespace.neura');
  const c = (await fixture('imports-c')).at('import c(');
  scoped(c, 'c', 'keyword.other.import.c.neura');
  scoped(c, 'stdlib.h', 'string.quoted.double.neura');
  scoped(c, 'clib', 'entity.name.namespace.alias.neura');
  const [artifact] = await tokenize('import "lib/stats.nir".Helpers; import "lib/stats.nir" as stats;');
  scoped(artifact, 'lib/stats.nir', 'string.quoted.double.neura');
  scoped(artifact, 'stats', 'entity.name.namespace.alias.neura');
  const [retired] = await tokenize('let console = import:Std.Io.Console;');
  scoped(retired, ':', 'invalid.deprecated.import.neura');
  const [later] = await tokenize('import Std.Io.Console;\nlet after = 1;');
  const lines = await tokenize('import Std.Io.Console;\nlet after = 1;');
  scoped(lines[1], 'after', 'variable.other.readwrite.declaration.neura');
  assert.ok(later.length);
  const [names] = await tokenize('let s = text.from(1); let e = ext.extensions; let k = c(1);');
  assert.ok(!names.some(t => t.scopes.some(s => /keyword\.other\.(?:from|import)/.test(s))), 'from, extensions and c are words only in imports');
});
test('derive, law, proof and invariant', async () => {
  const d = await fixture('derive');
  scoped(d.at('let AccountJson'), 'derive', 'keyword.other.derive.neura');
  scoped(d.at('field Account.label'), 'field', 'keyword.other.derive.mapping.neura');
  scoped(d.at('variant Mode.Slow'), 'variant', 'keyword.other.derive.mapping.neura');
  const l = await fixture('laws');
  const law = l.at('export let DoubleInversion = law');
  scoped(law, 'DoubleInversion', 'entity.name.type.law.neura');
  scoped(law, 'law', 'storage.type.law.neura');
  scoped(l.at('for flag: bool'), 'for', 'keyword.other.law.neura');
  scoped(l.at('for flag: bool'), 'bool', 'support.type.primitive.neura');
  scoped(l.at('claim: { invert'), 'claim', 'keyword.other.law.neura');
  scoped(l.at('given identity'), 'given', 'keyword.other.law.neura');
  scoped(l.at('holds: true'), 'holds', 'keyword.other.law.neura');
  const proof = l.at('| proof: {');
  scoped(proof, '|', 'punctuation.separator.accessor.neura');
  scoped(proof, 'proof', 'storage.modifier.neura');
  scoped(l.at('false => {==}'), '{==}', 'keyword.operator.reflexivity.neura');
  scoped(l.at('match (flag)'), 'match', 'keyword.control.neura');
  scoped(l.at('| proof: {==};'), '{==}', 'keyword.operator.reflexivity.neura');
  const inherited = await fixture('laws-inheritance');
  scoped(inherited.at('proof let AlwaysTrue'), 'proof', 'storage.modifier.neura');
  scoped(inherited.at('proof let AlwaysTrue'), 'AlwaysTrue', 'entity.name.type.law.neura');
  scoped(inherited.at('proof let AlwaysTrue'), '{==}', 'keyword.operator.reflexivity.neura');
  const invariant = await fixture('laws-invariant');
  scoped(invariant.at('invariant law'), 'invariant', 'storage.modifier.neura');
  scoped(invariant.at('invariant law'), 'law', 'storage.type.law.neura');
  scoped(invariant.at('holds: true'), 'holds', 'keyword.other.law.neura');
  const [names] = await tokenize('let a = (law)(); let b = x.law(1); let c = claim + given;');
  assert.ok(!names.some(t => t.scopes.some(s => /law|invariant/.test(s) && !/meta/.test(s))), 'law words are names outside their forms');
  const after = await tokenize('let L = law (\n    claim: { true == true : bool };\n);\nlet next = 1;');
  scoped(after[3], 'next', 'variable.other.readwrite.declaration.neura');
});
test('tags: the dot sigil, groups and arguments, on declarations, parameters and variants; # is retired', async () => {
  const f = await fixture('tags');
  const plain = f.at('.Internal');
  scoped(plain, '.', 'punctuation.definition.annotation.neura');
  scoped(plain, 'Internal', 'entity.name.tag.neura');
  const withArguments = f.at('.Deprecated(as_of');
  scoped(withArguments, 'Deprecated', 'entity.name.tag.neura');
  scoped(withArguments, 'as_of', 'variable.parameter.label.neura');
  scoped(withArguments, 'area', 'variable.other.readwrite.neura');
  const group = f.at('.[Inline(always: true), Since("0.2.0")]');
  scoped(group, 'Inline', 'entity.name.tag.neura');
  scoped(group, 'Since', 'entity.name.tag.neura');
  scoped(group, 'always', 'variable.parameter.label.neura');
  scoped(group, ']', 'punctuation.section.annotation.end.neura');
  const parameter = f.at('func(.Unit("ms") timeout');
  scoped(parameter, 'Unit', 'entity.name.tag.neura');
  scoped(parameter, 'ms', 'string.quoted.double.neura');
  scoped(parameter, 'timeout', 'variable.parameter.neura');
  scoped(parameter, 'int64', 'support.type.primitive.neura');
  scoped(f.at('.Likely Ready'), 'Likely', 'entity.name.tag.neura');
  scoped(f.at('.ThreadSafe'), 'ThreadSafe', 'entity.name.tag.neura');
  scoped(f.at('.Pure'), 'Pure', 'entity.name.tag.neura');
  const chain = await tokenize('let r = builder\n    .with_header("a", "b")\n    .Build();\nlet q = items.Count;');
  for (const line of chain) assert.ok(!line.some(t => t.scopes.includes('entity.name.tag.neura') && t.text !== 'Build'), 'a lowercase member on a continuation line is not a tag');
  assert.ok(chain[1].some(t => t.text === 'with_header' && t.scopes.includes('entity.name.function.member.neura')));
  assert.ok(!chain[3].some(t => t.scopes.includes('entity.name.tag.neura')), 'a member after an expression is not a tag');
  const [hash] = await tokenize('#NoDiscard');
  scoped(hash, '#', 'invalid.deprecated.sigil.neura');
  scoped(hash, 'NoDiscard', 'entity.name.tag.neura');
  const [hashGroup] = await tokenize('#[Inline, Pure]');
  scoped(hashGroup, '#', 'invalid.deprecated.sigil.neura');
});
test('control: unless, loop, with, if expressions, ranges, defer, using, generators, typeof and nameof', async () => {
  const f = await fixture('control');
  const guard = f.at('return unless (name == "") name');
  scoped(guard, 'return', 'keyword.control.neura');
  scoped(guard, 'unless', 'keyword.control.conditional.unless.neura');
  scoped(f.at('return unless (!finished)'), 'unless', 'keyword.control.conditional.unless.neura');
  scoped(f.at('    loop {'), 'loop', 'keyword.control.loop.neura');
  scoped(f.at('} while (n > 0)'), 'while', 'keyword.control.neura');
  scoped(f.at('    do {'), 'do', 'keyword.control.neura');
  scoped(f.at('=> with(user)'), 'with', 'keyword.other.with.neura');
  scoped(f.at('=> with(user)'), 'name', 'variable.parameter.label.neura');
  scoped(f.at('return if (x > 0)'), 'if', 'keyword.control.neura');
  scoped(f.at('const larger'), 'else', 'keyword.control.neura');
  scoped(f.at('for (let i in 0 ..= limit : 2)'), '..=', 'keyword.operator.range.neura');
  scoped(f.at('for (let i in 0 ..= limit : 2)'), ':', 'punctuation.separator.colon.neura');
  scoped(f.at('typeof(value)'), 'typeof', 'keyword.operator.expression.typeof.neura');
  scoped(f.at('nameof(User.name)'), 'nameof', 'keyword.operator.expression.nameof.neura');
  scoped(f.at('defer audit.end_section'), 'defer', 'keyword.control.defer.neura');
  scoped(f.at('using (const source'), 'using', 'keyword.control.using.neura');
  scoped(f.at('yield index * index'), 'yield', 'keyword.control.yield.neura');
  scoped(f.at('const squares = iterator'), 'iterator', 'storage.type.iterator.neura');
  scoped(f.at('return new iterator()'), 'iterator', 'storage.type.iterator.neura');
  const [members] = await tokenize('let n = p.with(f) + p.loop + p.unless + x.iterator() + y.defer(1) + z.using(2);');
  assert.ok(!members.some(t => ['with', 'loop', 'unless', 'iterator', 'defer', 'using'].includes(t.text) && t.scopes.some(s => /^(?:keyword|storage)\./.test(s) && !s.startsWith('keyword.operator'))), 'reserved words after a dot are members');
  const [names] = await tokenize('let x = loop(1) + unless(3);');
  assert.ok(!names.some(t => t.scopes.some(s => /keyword\.(?:control\.loop|other\.with|control\.conditional)/.test(s))), 'calls named like reserved words that begin no form there');
});
test('retired 0.3.1 spellings are marked invalid.deprecated instead of colored as keywords', async () => {
  const cases = [
    ['let x = ok ? 1 : 2;', '?', 'invalid.deprecated.operator.conditional.neura'],
    ['if (not ready) { }', 'not', 'invalid.deprecated.operator.neura'],
    ['if (a and b) { }', 'and', 'invalid.deprecated.operator.neura'],
    ['if (a or b) { }', 'or', 'invalid.deprecated.operator.neura'],
    ['let r = match.is (v) { _ => 1 };', 'is', 'invalid.deprecated.match-is.neura'],
    ['let c = new with(p) { x: 1 };', 'new', 'invalid.deprecated.new.neura'],
    ['export let init = func(x: int) => set;', 'set', 'invalid.deprecated.constructor-shorthand.neura'],
    ['let.override f = func {};', '.override', 'invalid.deprecated.modifier.neura'],
    ['let.promote M = 1;', '.promote', 'invalid.deprecated.modifier.neura'],
    ['let m = import:Std.Math;', ':', 'invalid.deprecated.import.neura'],
    ['let xs: int[list] = new();', '[list]', 'invalid.deprecated.suffix.neura'],
    ['#Pure', '#', 'invalid.deprecated.sigil.neura'],
    ['return value unless guard;', 'unless', 'invalid.deprecated.unless.neura'],
    ['using (file = open()) { }', 'using', 'invalid.deprecated.using.neura'],
  ];
  for (const [source, text, scope] of cases) {
    const [tokens] = await tokenize(source);
    assert.ok(hasScope(tokens, text, scope), `${source}: ${text} should be ${scope}`);
  }
  const [overload] = await tokenize('const write = func(a: int) { } or func(a: string) { };');
  scoped(overload, 'or', 'keyword.control.overload.neura');
  const [kept] = await tokenize('const f = func() { } or func(x: int) { };');
  assert.ok(!kept.some(t => t.scopes.some(s => s.startsWith('invalid.'))), 'or between overloads stays');
});
function luminance(hex) {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return channels.reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
}
function contrast(a, b) { const vals = [luminance(a), luminance(b)].sort((a, b) => a - b); return (vals[1] + .05) / (vals[0] + .05); }
test('all four themes meet source-text contrast and map the complete semantic taxonomy', () => {
  for (const file of ['neura-dark.json', 'neura-light.json', 'neura-dark-vivid.json', 'neura-light-vivid.json']) {
    const theme = JSON.parse(fs.readFileSync(path.join(root, 'themes', file), 'utf8'));
    assert.equal(theme.semanticHighlighting, true);
    const bg = theme.colors['editor.background'];
    for (const [type, style] of Object.entries(theme.semanticTokenColors)) {
      const color = typeof style === 'string' ? style : style.foreground;
      if (color) assert.ok(contrast(color, bg) >= 4.5, `${file}: ${type} (${color}) has insufficient contrast`);
    }
    for (const rule of theme.tokenColors) assert.ok(contrast(rule.settings.foreground, bg) >= 4.5, `${file}: ${rule.name}`);
    for (const type of ['namespace', 'class', 'interface', 'enum', 'typeParameter', 'parameter', 'property', 'enumMember', 'function', 'method', 'neuraGetter', 'neuraSetter', 'neuraAccessorRead', 'neuraAccessorWrite', 'neuraStorage', 'neuraModule', 'neuraConstructor', 'neuraDestructor']) assert.ok(theme.semanticTokenColors[type], `${file}: missing ${type}`);
  }
});
test('language configuration and snippets use the actual comment/test/entry conventions', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'language-configuration.json'), 'utf8'));
  assert.deepEqual(config.comments, { lineComment: '//' });
  const snippets = JSON.parse(fs.readFileSync(path.join(root, 'snippets/neura.code-snippets'), 'utf8'));
  assert.ok(snippets['Application entry'].body.join('\n').includes('module:program.Entry'));
  assert.ok(snippets['Test function'].body.join('\n').includes('export let test_'));
  assert.ok(snippets['For each'].body[0].startsWith('for (let '));
  assert.ok(Object.values(snippets).every(s => !s.body.join('\n').includes('#Test')));
  assert.ok(Object.keys(snippets).length >= 30);
});
test('gallery tokenizes without grammar stalls across its full text', async () => {
  const text = fs.readFileSync(path.join(root, 'examples/token-gallery.nra'), 'utf8');
  const lines = await tokenize(text);
  assert.equal(lines.length, text.split('\n').length);
  assert.ok(lines.flat().some(t => t.scopes.includes('entity.name.function.accessor.neura')));
});
