FROM python:3.13-slim
RUN pip install --no-cache-dir paho-mqtt==2.1.0
COPY verlauf.py /app/verlauf.py
CMD ["python", "-u", "/app/verlauf.py"]
