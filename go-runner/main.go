//go:build js && wasm

// Runs Go code in the browser with Yaegi, a Go interpreter, then the tests after it.
package main

import (
	"bytes"
	"errors"
	"fmt"
	"reflect"
	"regexp"
	"strings"
	"syscall/js"

	"github.com/traefik/yaegi/interp"
	"go-runner/symbols"
)

const maxOutput = 100 * 500

// Yaegi runs main again after every Eval in package main, so main gets another name and is called once.
var mainFunc = regexp.MustCompile(`(?m)^func\s+main\s*\(\s*\)`)

type limited struct{ bytes.Buffer }

func (l *limited) Write(p []byte) (int, error) {
	if room := maxOutput - l.Len(); room > 0 {
		if len(p) > room {
			l.Buffer.Write(p[:room])
		} else {
			l.Buffer.Write(p)
		}
	}
	return len(p), nil
}

var (
	position  = regexp.MustCompile(`(?s)^(?:_\.go:)?(\d+):\d+: (.*)$`)
	panicLine = regexp.MustCompile(`(?m)^(\d+):\d+: panic: .*\n?`)
)

// tidy turns Yaegi's "5:1: message" into "message (line 5)". A panic gets no line: Yaegi gives the first line of
// the function it happened in, not the line itself.
func tidy(err error) string {
	var p interp.Panic
	if errors.As(err, &p) {
		return fmt.Sprintf("panic: %v", p.Value)
	}
	if found := position.FindStringSubmatch(err.Error()); found != nil {
		return found[2] + " (line " + found[1] + ")"
	}
	return err.Error()
}

// bare drops the "1:28: " Yaegi puts before errors in a test's one line.
func bare(err error) string {
	if found := position.FindStringSubmatch(err.Error()); found != nil {
		return found[2]
	}
	return err.Error()
}

func describe(v reflect.Value) string {
	if !v.IsValid() {
		return "nil"
	}
	return fmt.Sprintf("%#v", v.Interface())
}

func run(code string, tests [][2]string) map[string]any {
	var stdout, stderr limited
	i := interp.New(interp.Options{Stdout: &stdout, Stderr: &stderr})
	_ = i.Use(stdlib.Symbols)
	results := []any{}
	var problem any
	func() {
		defer func() {
			if r := recover(); r != nil {
				problem = fmt.Sprintf("panic: %v", r)
			}
		}()
		hasMain := mainFunc.MatchString(code)
		if _, err := i.Eval(mainFunc.ReplaceAllString(code, "func userMain()")); err != nil {
			problem = tidy(err)
			return
		}
		if hasMain {
			if _, err := i.Eval("userMain()"); err != nil {
				problem = tidy(err)
				return
			}
		}
		for _, test := range tests {
			actual, err := evalOne(i, test[0])
			if err != nil {
				results = append(results, map[string]any{"call": test[0], "expected": test[1], "actual": bare(err), "passed": false})
				continue
			}
			expected, err := evalOne(i, test[1])
			passed := err == nil && actual.IsValid() && expected.IsValid() && reflect.DeepEqual(actual.Interface(), expected.Interface())
			results = append(results, map[string]any{"call": test[0], "expected": test[1], "actual": describe(actual), "passed": passed})
		}
	}()
	return map[string]any{"stdout": stdout.String(), "stderr": panicLine.ReplaceAllString(stderr.String(), ""), "error": problem, "results": results}
}

func evalOne(i *interp.Interpreter, expression string) (v reflect.Value, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("panic: %v", r)
		}
	}()
	return i.Eval(strings.TrimSpace(expression))
}

func main() {
	js.Global().Set("runGo", js.FuncOf(func(this js.Value, args []js.Value) any {
		var tests [][2]string
		list := args[1]
		for n := 0; n < list.Length(); n++ {
			tests = append(tests, [2]string{list.Index(n).Index(0).String(), list.Index(n).Index(1).String()})
		}
		answer := run(args[0].String(), tests)
		results := answer["results"].([]any)
		out := js.Global().Get("Object").New()
		out.Set("stdout", answer["stdout"])
		out.Set("stderr", answer["stderr"])
		if answer["error"] != nil {
			out.Set("error", answer["error"])
		}
		array := js.Global().Get("Array").New()
		for _, r := range results {
			array.Call("push", js.ValueOf(r))
		}
		out.Set("results", array)
		return out
	}))
	select {}
}
