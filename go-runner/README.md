# Go runner

Run in a Go code session uses [Yaegi](https://github.com/traefik/yaegi), a Go interpreter, built for the browser. `main.go` gives the page one function, `runGo(code, tests)`, which runs the code and then each test, and returns the output and the results. `lib/runGo.ts` loads it in a sandboxed worker.

`symbols/` holds the standard packages code can import: fmt, strings, strconv, sort, slices, maps, math, time and a few more. Each file is copied unchanged from Yaegi's `stdlib` folder (v0.16.3, Apache 2.0 license). Taking all of them makes the download three times bigger.

## Rebuilding

After changing `main.go` or `symbols/`, build the file the site serves:

```sh
cd go-runner
GOOS=js GOARCH=wasm go build -ldflags="-s -w" -o ../public/run/go.wasm .
cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" ../public/run/wasm_exec.js
```

`wasm_exec.js` must come from the same Go version that built `go.wasm`.
