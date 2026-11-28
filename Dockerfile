FROM python:3.13-slim

WORKDIR /app

# Install dependencies first so Docker can cache this layer between code changes.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY public ./public

# Run as a normal user, with a writable folder for the ledger file.
RUN useradd --create-home bolo && mkdir -p /app/data && chown bolo:bolo /app/data
USER bolo

ENV PORT=3000
EXPOSE 3000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
