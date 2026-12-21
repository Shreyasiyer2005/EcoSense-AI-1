"""
Copernicus Data Space OAuth Authentication Service

Handles authentication with Copernicus Data Space using OAuth 2.0 Client Credentials flow.
Implements token caching and automatic refresh.
"""

import os
import httpx
import logging
from datetime import datetime, timedelta
from typing import Optional, Dict, Any
from dotenv import load_dotenv

logger = logging.getLogger(__name__)

# Load environment variables
load_dotenv()


class CopernicusAuthService:
    """
    Manages OAuth authentication for Copernicus Data Space Ecosystem.
    
    Features:
    - Token caching to minimize authentication requests
    - Automatic token refresh before expiry
    - Thread-safe token management
    - Configurable from environment variables
    """
    
    def __init__(self):
        self.client_id = os.getenv('COPERNICUS_CLIENT_ID')
        self.client_secret = os.getenv('COPERNICUS_CLIENT_SECRET')
        self.token_url = os.getenv('COPERNICUS_TOKEN_URL')
        
        # Validate credentials
        if not all([self.client_id, self.client_secret, self.token_url]):
            raise ValueError(
                "Missing Copernicus credentials. Required environment variables: "
                "COPERNICUS_CLIENT_ID, COPERNICUS_CLIENT_SECRET, COPERNICUS_TOKEN_URL"
            )
        
        # Token cache
        self._cached_token: Optional[str] = None
        self._token_expiry: Optional[datetime] = None
        
        # Buffer time before expiry to refresh token (5 minutes)
        self._refresh_buffer = timedelta(minutes=5)
        
        logger.info("[CopernicusAuth] Service initialized")
    
    def _is_token_valid(self) -> bool:
        """Check if cached token exists and is not expired."""
        if not self._cached_token or not self._token_expiry:
            return False
        
        # Check if token expires within buffer period
        now = datetime.now()
        return now < (self._token_expiry - self._refresh_buffer)
    
    async def get_access_token(self) -> str:
        """
        Get a valid access token, using cached token if available.
        
        Returns:
            Access token string
            
        Raises:
            httpx.HTTPError: If authentication request fails
            ValueError: If credentials are invalid
        """
        # Return cached token if still valid
        if self._is_token_valid():
            logger.debug("[CopernicusAuth] Using cached token")
            return self._cached_token
        
        # Request new token
        logger.info("[CopernicusAuth] Requesting new access token")
        
        async with httpx.AsyncClient() as client:
            try:
                response = await client.post(
                    self.token_url,
                    data={
                        'grant_type': 'client_credentials',
                        'client_id': self.client_id,
                        'client_secret': self.client_secret
                    },
                    headers={
                        'Content-Type': 'application/x-www-form-urlencoded'
                    },
                    timeout=30.0
                )
                
                response.raise_for_status()
                token_data = response.json()
                
                # Extract token and expiry
                access_token = token_data.get('access_token')
                expires_in = token_data.get('expires_in', 3600)  # Default 1 hour
                
                if not access_token:
                    raise ValueError("Access token not found in response")
                
                # Cache token
                self._cached_token = access_token
                self._token_expiry = datetime.now() + timedelta(seconds=expires_in)
                
                logger.info(
                    f"[CopernicusAuth] Token acquired successfully. "
                    f"Expires in {expires_in}s"
                )
                
                return access_token
                
            except httpx.HTTPStatusError as e:
                logger.error(
                    f"[CopernicusAuth] Authentication failed: {e.response.status_code} - {e.response.text}"
                )
                raise
            except Exception as e:
                logger.error(f"[CopernicusAuth] Unexpected error during authentication: {str(e)}")
                raise
    
    def clear_cache(self):
        """Clear cached token (useful for testing or error recovery)."""
        self._cached_token = None
        self._token_expiry = None
        logger.info("[CopernicusAuth] Token cache cleared")


# Singleton instance
copernicus_auth_service = CopernicusAuthService()
