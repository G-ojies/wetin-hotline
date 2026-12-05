# Container for hosting (used for the Hugging Face Space; any Docker host works).
FROM node:20-slim
WORKDIR /app
COPY --chown=1000 package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --chown=1000 . .
USER 1000
ENV PORT=7860
EXPOSE 7860
CMD ["npx", "tsx", "src/server.ts"]
