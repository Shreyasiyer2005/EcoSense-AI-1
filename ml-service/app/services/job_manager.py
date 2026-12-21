"""
Background Job Manager for Long-Running Tasks

Manages asynchronous processing with job IDs, status tracking and result storage.
"""

import uuid
import time
import logging
from typing import Dict, Any, Optional
from datetime import datetime, timedelta
from enum import Enum

logger = logging.getLogger(__name__)


class JobStatus(str, Enum):
    PENDING = "pending"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


class JobManager:
    """Manages background job state and results"""
    
    def __init__(self):
        self.jobs: Dict[str, Dict[str, Any]] = {}
        self.max_age_hours = 2  # Clean up jobs older than 2 hours
        logger.info("[JobManager] Initialized")
    
    def create_job(self, job_type: str, metadata: Dict[str, Any] = None) -> str:
        """
        Create a new job and return its ID.
        
        Args:
            job_type: Type of job (e.g., "land_cover_classification")
            metadata: Additional job metadata
            
        Returns:
            Job ID (UUID)
        """
        job_id = str(uuid.uuid4())
        
        self.jobs[job_id] = {
            "id": job_id,
            "type": job_type,
            "status": JobStatus.PENDING,
            "created_at": datetime.utcnow(),
            "updated_at": datetime.utcnow(),
            "started_at": None,
            "completed_at": None,
            "progress": 0,
            "stage": "initialized",
            "metadata": metadata or {},
            "result": None,
            "error": None
        }
        
        logger.info(f"[JobManager] Created job {job_id} ({job_type})")
        return job_id
    
    def get_job(self, job_id: str) -> Optional[Dict[str, Any]]:
        """Get job information by ID"""
        job = self.jobs.get(job_id)
        if job:
            # Return copy to prevent external modification
            return job.copy()
        return None
    
    def update_job_status(
        self, 
        job_id: str, 
        status: JobStatus,
        progress: int = None,
        stage: str = None,
        error: str = None
    ):
        """Update job status and metadata"""
        if job_id not in self.jobs:
            logger.warning(f"[JobManager] Job {job_id} not found")
            return
        
        job = self.jobs[job_id]
        job["status"] = status
        job["updated_at"] = datetime.utcnow()
        
        if progress is not None:
            job["progress"] = progress
        
        if stage is not None:
            job["stage"] = stage
        
        if error is not None:
            job["error"] = error
        
        if status == JobStatus.PROCESSING and job["started_at"] is None:
            job["started_at"] = datetime.utcnow()
        
        if status in [JobStatus.COMPLETED, JobStatus.FAILED]:
            job["completed_at"] = datetime.utcnow()
            
            # Calculate processing time
            if job["started_at"]:
                processing_time = (job["completed_at"] - job["started_at"]).total_seconds()
                logger.info(f"[JobManager] Job {job_id} {status} in {processing_time:.1f}s")
    
    def set_job_result(self, job_id: str, result: Any):
        """Store job result"""
        if job_id not in self.jobs:
            logger.warning(f"[JobManager] Job {job_id} not found")
            return
        
        self.jobs[job_id]["result"] = result
        logger.info(f"[JobManager] Result stored for job {job_id}")
    
    def cleanup_old_jobs(self):
        """Remove jobs older than max_age_hours"""
        cutoff_time = datetime.utcnow() - timedelta(hours=self.max_age_hours)
        
        jobs_to_remove = [
            job_id for job_id, job in self.jobs.items()
            if job["created_at"] < cutoff_time
        ]
        
        for job_id in jobs_to_remove:
            del self.jobs[job_id]
            logger.info(f"[JobManager] Cleaned up old job {job_id}")
        
        if jobs_to_remove:
            logger.info(f"[JobManager] Cleaned up {len(jobs_to_remove)} old jobs")
    
    def get_stats(self) -> Dict[str, int]:
        """Get job statistics"""
        stats = {
            "total": len(self.jobs),
            "pending": 0,
            "processing": 0,
            "completed": 0,
            "failed": 0
        }
        
        for job in self.jobs.values():
            status = job["status"]
            if status == JobStatus.PENDING:
                stats["pending"] += 1
            elif status == JobStatus.PROCESSING:
                stats["processing"] += 1
            elif status == JobStatus.COMPLETED:
                stats["completed"] += 1
            elif status == JobStatus.FAILED:
                stats["failed"] += 1
        
        return stats


# Singleton instance
job_manager = JobManager()
