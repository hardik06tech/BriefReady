from fastapi import FastAPI

from app.api.truth_engine_router import router as truth_engine_router

app = FastAPI(
    title="BriefReady API",
    description="Backend API for BriefReady",
    version="1.0.0"
)

app.include_router(truth_engine_router)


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
