FROM ghcr.io/graalvm/native-image-community:25 AS build
RUN microdnf install -y findutils && microdnf clean all
WORKDIR /src
COPY gradlew settings.gradle build.gradle ./
COPY gradle gradle
RUN chmod +x gradlew && ./gradlew --no-daemon dependencies
COPY src src
RUN ./gradlew --no-daemon nativeCompile -x test

FROM gcr.io/distroless/base-debian12:nonroot
WORKDIR /app
COPY --from=build /src/build/native/nativeCompile/PetroTrend /app/petrotrend
EXPOSE 8080
ENTRYPOINT ["/app/petrotrend"]
