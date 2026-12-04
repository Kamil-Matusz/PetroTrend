FROM ghcr.io/graalvm/native-image-community:25@sha256:0d936f32bb8acb5bc60c41b33e05f064d7a6aaf36b726538296c54949bd4a3c0 AS build
RUN microdnf install -y findutils && microdnf clean all
WORKDIR /src
COPY gradlew settings.gradle build.gradle ./
COPY gradle gradle
RUN chmod +x gradlew && ./gradlew --no-daemon dependencies
COPY src src
RUN ./gradlew --no-daemon nativeCompile -x test

FROM gcr.io/distroless/base-debian12:nonroot@sha256:7f0c72cd138b442ae0deeb69c08b1acf5525439ba251a49ad93c320a061567e5
WORKDIR /app
COPY --from=build /src/build/native/nativeCompile/PetroTrend /app/petrotrend
EXPOSE 8080
ENTRYPOINT ["/app/petrotrend"]
