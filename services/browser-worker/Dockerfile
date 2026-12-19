FROM mcr.microsoft.com/playwright:v1.57.0-noble
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts
COPY src ./src
ENV NODE_ENV=production
EXPOSE 10000
# The official Playwright image provides pwuser; never run untrusted page parsing as root.
USER pwuser
CMD ["node", "src/server.js"]
