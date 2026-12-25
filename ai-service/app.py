"""BloodLink AI Service - FastAPI application.
Provides explainable donor matching and blood demand forecasting.
"""

import os
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Dict, Any, Optional

from matching import (
    rank_donor_candidates,
    is_clinically_compatible,
    calculate_haversine_distance,
    check_donor_interval_eligibility
)
from forecasting import (
    train_and_forecast_demand,
    generate_synthetic_historical_demand
)

app = FastAPI(
    title="BloodLink AI Engine",
    description="Explainable donor matching & clinical compatibility service, plus scikit-learn demand forecaster.",
    version="1.0.0"
)

_raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
_allowed_origins = [origin.strip() for origin in _raw_origins.split(",") if origin.strip()]
_allow_credentials = "*" not in _allowed_origins

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=_allow_credentials,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-AI-Service-Key"],
)


class DonorCandidateInput(BaseModel):
    id: str
    user_id: Optional[str] = None
    donor_name: Optional[str] = "Anonymous Donor"
    blood_group: str
    city: Optional[str] = None
    area: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    travel_radius_km: int = 25
    is_available: bool = True
    consent_emergency_alerts: bool = True
    consent_share_approx_location: bool = True
    last_donation_date: Optional[str] = None
    total_donations: int = 0


class BloodRequestInput(BaseModel):
    request_id: Optional[str] = None
    blood_group: str
    blood_component: str = "Whole Blood"
    units_needed: int = 1
    urgency: str = "high"
    city: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None


class MatchRankingRequest(BaseModel):
    request: BloodRequestInput
    donors: List[DonorCandidateInput]


class ForecastRequest(BaseModel):
    blood_group: str = "O+"
    blood_component: str = "Whole Blood"
    forecast_horizon_days: int = Field(default=7, ge=1, le=30)
    current_available_stock: int = Field(default=15, ge=0)
    historical_records: Optional[List[Dict[str, Any]]] = None


@app.get("/")
@app.get("/health")
def health():
    return {
        "status": "healthy",
        "service": "BloodLink AI Engine",
        "version": "1.0.0",
        "models_ready": True
    }


@app.post("/api/v1/matching/rank-donors")
def match_and_rank_donors(payload: MatchRankingRequest):
    try:
        req_dict = payload.request.model_dump()
        donor_list = [d.model_dump() for d in payload.donors]
        ranked = rank_donor_candidates(req_dict, donor_list)
        return {
            "success": True,
            "request_blood_group": payload.request.blood_group,
            "blood_component": payload.request.blood_component,
            "total_candidates_evaluated": len(payload.donors),
            "qualified_donors_count": len(ranked),
            "ranked_donors": ranked
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/v1/forecast/demand")
def forecast_demand(payload: ForecastRequest):
    try:
        result = train_and_forecast_demand(
            history_records=payload.historical_records,
            blood_group=payload.blood_group,
            blood_component=payload.blood_component,
            forecast_horizon_days=payload.forecast_horizon_days,
            current_available_stock=payload.current_available_stock
        )
        return {"success": True, "data": result}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


class RegionalInventoryItem(BaseModel):
    city: str
    blood_group: str
    units_available: int = Field(ge=0)
    units_requested: int = Field(default=0, ge=0)


class RegionalRiskRequest(BaseModel):
    items: List[RegionalInventoryItem]


@app.post("/api/v1/intelligence/regional-risk")
def regional_shortage_risk(payload: RegionalRiskRequest):
    """Aggregate supply vs. demand by city and blood group to flag shortage risks."""
    buckets: Dict[tuple, Dict[str, Any]] = {}
    for item in payload.items:
        key = (item.city.strip(), item.blood_group.strip())
        if key not in buckets:
            buckets[key] = {
                "city": key[0],
                "blood_group": key[1],
                "units_available": 0,
                "units_requested": 0,
            }
        buckets[key]["units_available"] += item.units_available
        buckets[key]["units_requested"] += item.units_requested

    results = []
    for data in buckets.values():
        gap = data["units_available"] - data["units_requested"]
        if gap < 0 or data["units_available"] <= 2:
            risk = "critical"
        elif data["units_available"] <= 5 or gap <= 2:
            risk = "moderate"
        else:
            risk = "low"
        results.append({**data, "net_gap": gap, "risk_level": risk})

    risk_order = {"critical": 0, "moderate": 1, "low": 2}
    results.sort(key=lambda r: (risk_order[r["risk_level"]], r["net_gap"]))
    return {
        "success": True,
        "regions_evaluated": len(results),
        "critical_count": sum(1 for r in results if r["risk_level"] == "critical"),
        "risk_matrix": results,
        "disclaimer": "Aggregated operational risk indicator only; no personal donor data included.",
    }


@app.get("/api/v1/clinical/compatibility-check")
def check_compatibility(donor_group: str, recipient_group: str, component: str = "Whole Blood"):
    compatible = is_clinically_compatible(donor_group, recipient_group, component)
    return {
        "donor_group": donor_group,
        "recipient_group": recipient_group,
        "component": component,
        "is_compatible": compatible,
        "rules_source": "AABB / Red Cross Clinical Transfusion Guidelines"
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
