FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY dist/index.html dist/
COPY src/engine.js src/scoring.js src/match.js src/match-play.js src/
COPY server/index.cjs server/rooms.cjs server/
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server/index.cjs"]
