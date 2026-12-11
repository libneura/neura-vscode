# Highlighting

Neura contributes standard semantic token roles and the custom types `neuraGetter`, `neuraSetter`, `neuraAccessorRead`, `neuraAccessorWrite`, `neuraStorage`, `neuraModule`, `neuraConstructor`, and `neuraDestructor`. Custom types inherit standard method, property, or namespace roles for compatibility with other themes.

Modifiers include declaration/definition, readonly, static, deprecated, abstract, documentation, defaultLibrary, exported, override, captured, deferred, reference, scopeBound, transferable, and synchronized. Balanced themes group related meanings into comfortable color families; Vivid distinguishes more roles.

The parser decides contextual words. `last`, `scope`, `spawn`, `select`, `get`, `set`, and `value` are ordinary identifiers outside their grammatical roles. Semantic resolution distinguishes backing storage from accessor calls and generic parameters from concrete types.

Neura 0.3.1 reserves sixteen words (`record`, `last`, `virtual`, `extension`, `defer`, `using`, `scope`, `spawn`, `select`, `iterator`, `loop`, `unless`, `with`, `mut`, `sealed`, `synchronized`) beside the keywords. The TextMate grammar colors them only in their forms, so `items.last()` and `p.with(f)` stay ordinary names. A spelling that 0.3.1 retired is scoped `invalid.deprecated.*` instead of as a keyword, so a theme can mark it:

| Form | Scopes |
| --- | --- |
| `defer call;`, `using (const name = value) { }`, `yield value;`, `return unless (guard) value;`, `loop { }` | `keyword.control.defer`, `keyword.control.using`, `keyword.control.yield`, `keyword.control.conditional.unless`, `keyword.control.loop` |
| `iterator(...) -> T { }`, `record (...)`, `record { x: 1 }`, `with(source) { x: 1 }` | `storage.type.iterator`, `storage.type.record`, `keyword.other.with` |
| `match (value) { name: Type => ..., record { x: 0, y } => ..., nil => ..., _ => ... }`, `x is y: T`, `x !is T` | `keyword.control`, `variable.other.readwrite.declaration`, `keyword.operator.word` |
| `let C = class (export x: int) implements I`, `class : Base`, `export override let`, `mut`, `sealed`, `synchronized`, `\| virtual get:`, `\| override get:` | `meta.class.header`, `storage.modifier`, `storage.modifier.accessor` |
| `let a, b = 1, 2;`, `a, b = b, a;`, `let id: int64, name: string` | `variable.other.readwrite.declaration`, `meta.binding.multiple` |
| `import A.B as c;`, `import * from M;`, `import { A, B as C } from M;`, `import extensions from M;`, `import c("h.h") as n;` | `storage.type`, `entity.name.namespace`, `keyword.other.from`, `keyword.other.import.extensions`, `keyword.other.import.c` |
| `List<T>`, `Map<K, V>`, `&T`, `&place`, `T?`, `T??`, `x as T?` | `entity.name.type`, `keyword.operator.reference`, `keyword.operator.optional` |
| `?.`, `??`, postfix `?`, `===`, `!==`, `..=` | `punctuation.accessor.optional`, `keyword.operator.coalescing`, `keyword.operator.propagation`, `keyword.operator.identity`, `keyword.operator.range` |
| `'A'`, `b'A'`, `'\n'`, `120'000'000`, `10u8`, `1.5f32`, `"\u{1F600}"`, `$"{name}: {count:>4}"` | `constant.character`, `constant.character.byte`, `constant.numeric` with `storage.type.numeric.suffix`, `constant.character.escape`, `string.interpolated` |
| `scope (g) { }`, `spawn call(x)`, `select { let m = ch.receive() => { } _ => { } }` | `keyword.control.scope`, `keyword.control.spawn`, `keyword.control.select` |
| `derive json.Codec<T> { field T.name: "..."; }`, `law (for x: T; claim: { ... };)`, `\| proof: { }`, `proof let N: {==};`, `invariant law` | `keyword.other.derive`, `storage.type.law`, `keyword.other.law`, `storage.modifier` |
| `.Pure`, `.Deprecated(as_of: "0.3.1")`, `.[Inline, Since("0.3.1")]` | `punctuation.definition.annotation`, `entity.name.tag` |
| `nameof(x)`, `typeof(x)`, `!`, `any` | `keyword.operator.expression.nameof`, `keyword.operator.expression.typeof`, `keyword.operator.logical`, `support.type.primitive` |
| `html(...) { <li>{name}</li> }`, `css { .card { ... } }` | `meta.embedded.block.html` and `meta.embedded.block.css`, with Neura holes and `@if`/`@for` blocks as `meta.interpolation` and `keyword.control.template` |

Retired spellings and their scopes: `match.is` (`invalid.deprecated.match-is`), `new with(...)` (`invalid.deprecated.new`), `=> set` (`invalid.deprecated.constructor-shorthand`), `let.override` and other dotted modifiers (`invalid.deprecated.modifier`), `import:` (`invalid.deprecated.import`), `T[list]` (`invalid.deprecated.suffix`), `c ? a : b` (`invalid.deprecated.operator.conditional`), `not`, `and`, `or` (`invalid.deprecated.operator`; `or` before `func` is the overload separator and stays), `return v unless g;` (`invalid.deprecated.unless`), `using (x = v)` (`invalid.deprecated.using`), and the `#` tag sigil (`invalid.deprecated.sigil`). The grammar is a heuristic: it marks a class-hook clause or a header that continues on a second line as ordinary text, and it cannot tell a type's `?` from propagation outside type positions.

The bodies of `html` and `css` forms are mapped to the HTML and CSS languages, so comment toggling and Emmet follow the language under the cursor.

Customize a category without replacing the whole theme:

```json
{
  "editor.semanticTokenColorCustomizations": {
    "rules": {
      "typeParameter:neura": "#C3AEFF",
      "neuraGetter:neura": "#91D5CB",
      "neuraSetter:neura": "#EDBB83"
    }
  }
}
```

These example colors target dark backgrounds. Check contrast when using a light theme. Diagnostics always have messages, codes, and visual markers in addition to color. The optional Neura artifact icon theme does not replace your existing icons automatically.
