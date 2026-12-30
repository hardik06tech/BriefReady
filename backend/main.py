from fastapi import FastAPI

app = FastAPI(
    title="BriefReady API",
    description="Backend API for BriefReady",
    version="1.0.0"
)


@app.get("/")
def home():
    return {
        "message": "Welcome to BriefReady API"
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "BriefReady Backend"
    }