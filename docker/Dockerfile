FROM node:24-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Disable Next.js telemetry
ENV NEXT_TELEMETRY_DISABLED=1

# Create .env file for build-time environment variables
ARG NEXT_PUBLIC_UMAMI_WEBSITE_ID
ARG NEXT_PUBLIC_UMAMI_URL
ENV NEXT_PUBLIC_UMAMI_WEBSITE_ID=${NEXT_PUBLIC_UMAMI_WEBSITE_ID}
ENV NEXT_PUBLIC_UMAMI_URL=${NEXT_PUBLIC_UMAMI_URL}
RUN echo "NEXT_PUBLIC_UMAMI_WEBSITE_ID=${NEXT_PUBLIC_UMAMI_WEBSITE_ID}" > .env
RUN echo "NEXT_PUBLIC_UMAMI_URL=${NEXT_PUBLIC_UMAMI_URL}" >> .env

COPY . .

RUN BETTER_AUTH_SECRET=build-only-placeholder-not-for-runtime-123456789 \
    BETTER_AUTH_URL=http://localhost:3000 npm run build
RUN npm prune --omit=dev 

FROM node:24-alpine AS deploy

WORKDIR /app

COPY --from=build /app/package.json ./
COPY --from=build /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=build /app/scripts/start-web.sh ./scripts/start-web.sh
EXPOSE 3000
CMD ["npm", "start"]