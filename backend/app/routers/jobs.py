"""Job status and live progress (admin only).

GET /jobs/{id}          current state
GET /jobs/{id}/events   server-sent events: one "data: {...}" line per progress update
                        until the job finishes (the admin page shows a live progress bar)
"""
from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from ..core.deps import AdminUser, Db, parse_object_id
from ..errors import NotFound
from ..services.jobs import jobs

router = APIRouter(prefix="/jobs", tags=["admin"])


def _from_doc(doc: dict) -> dict:
    return {"id": str(doc["_id"]), "kind": doc["kind"], "status": doc["status"],
            "progress": doc.get("progress"), "message": doc.get("message"),
            "params": doc.get("params"), "result": doc.get("result"), "error": doc.get("error"),
            "created_by": doc.get("created_by"), "created_at": doc.get("created_at"),
            "finished_at": doc.get("finished_at"), "events": []}


@router.get("/{job_id}")
async def get_job(job_id: str, admin: AdminUser, db: Db):
    state = jobs.state(job_id)
    if state:
        return state
    doc = await db.jobs.find_one({"_id": parse_object_id(job_id, "job id")})
    if doc is None:
        raise NotFound("Job not found")
    return _from_doc(doc)


@router.get("/{job_id}/events")
async def job_events(job_id: str, request: Request, admin: AdminUser, db: Db):
    if jobs.state(job_id) is None:
        doc = await db.jobs.find_one({"_id": parse_object_id(job_id, "job id")})
        if doc is None:
            raise NotFound("Job not found")

    async def stream():
        sent = 0
        while True:
            if await request.is_disconnected():
                break
            state = jobs.state(job_id)
            if state is None:  # finished before the server restarted: send the stored result
                doc = await db.jobs.find_one({"_id": parse_object_id(job_id)})
                yield f"data: {json.dumps(_from_doc(doc), default=str)}\n\n"
                break
            for ev in state["events"]:
                if ev["seq"] > sent:  # only lines this client has not had yet
                    yield f"data: {json.dumps({**ev, 'status': 'running'})}\n\n"
                    sent = ev["seq"]
            if state["status"] in ("done", "failed"):
                final = {k: state[k] for k in ("status", "progress", "message", "error")}
                final["result"] = state["result"]
                yield f"data: {json.dumps(final, default=str)}\n\n"
                break
            yield ": keep-alive\n\n"  # comment line: keeps proxies from closing the stream
            await asyncio.sleep(0.5)

    # "no-transform" stops proxies from gzipping the stream: the Next.js /api rewrite would
    # otherwise compress it, and gzip holds bytes back, so the browser saw no progress at all.
    # "X-Accel-Buffering: no" asks nginx-style proxies not to buffer it either.
    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})
