/** Neura 0.3.1 sources the extension writes for single-file project templates. No VS Code API: the unit tests load this file directly. */
export const application = `import Std.Io.Console as console;
import Std.Program as program;

/// The application entry point.
let App = module:program.Entry (
    export override let main = func(args: string[]) -> program.ExitCode {
        console.print_line("Hello, Neura!");
        return program.ExitCode.Ok;
    };
);
`;

export const library = `/// Small reusable arithmetic helpers.
let Arithmetic = module (
    /// Add two integers.
    /// @param left The first value.
    /// @param right The second value.
    /// @return The sum.
    export let add = func(left: int32, right: int32) -> int32 {
        return left + right;
    };
);
`;

export const tests = `import Std.Test as test;

let ExampleTests = module (
    export let test_addition = func() -> void {
        test.assert_equal_int32(2, 1 + 1);
    };
);
`;

/** The entry source of the "Application with a reusable module" template. */
export const multiApplication = application
    .replace('import Std.Program as program;', 'import Std.Program as program;\nimport Arithmetic as arithmetic;')
    .replace('console.print_line("Hello, Neura!");', 'console.print_line("2 + 3 = " + arithmetic.add(2, 3).to_string());');
