FROM golang:1.27 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -o /sync-server .

# No shell or package manager, only the server. It runs as root because Fly.io's disk belongs to root.
FROM gcr.io/distroless/static-debian12
COPY --from=build /sync-server /sync-server
ENTRYPOINT ["/sync-server"]
