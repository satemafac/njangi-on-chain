import React, { useEffect, useState, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Button, Sheet } from '@/components/njangi';

// Warning will show 1 minute before auto-logout
const WARNING_TIME = 14 * 60 * 1000; // 14 minutes in milliseconds
const COUNTDOWN_INTERVAL = 1000; // 1 second

export function IdleWarningModal() {
  const [showModal, setShowModal] = useState(false);
  const [countdown, setCountdown] = useState(60); // 60 seconds countdown
  const { isAuthenticated, logout, resetIdleTimer } = useAuth();
  const warningTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const countdownIntervalRef = useRef<NodeJS.Timeout | null>(null);
  
  useEffect(() => {
    if (!isAuthenticated) return;
    
    // Clear any existing timers when effect runs
    clearAllTimers();
    
    warningTimeoutRef.current = setTimeout(() => {
      setShowModal(true);
      
      // Start countdown
      let secondsLeft = 60;
      setCountdown(secondsLeft);
      
      countdownIntervalRef.current = setInterval(() => {
        secondsLeft -= 1;
        setCountdown(secondsLeft);
        
        // If countdown reaches 0, log the user out
        if (secondsLeft <= 0) {
          clearInterval(countdownIntervalRef.current!);
          countdownIntervalRef.current = null;
          logout();
        }
      }, COUNTDOWN_INTERVAL);
      
    }, WARNING_TIME);
    
    // Cleanup timeout when component unmounts or effect re-runs
    return clearAllTimers;
  }, [isAuthenticated, logout]);
  
  // Helper function to clear all timers
  const clearAllTimers = () => {
    if (warningTimeoutRef.current) {
      clearTimeout(warningTimeoutRef.current);
      warningTimeoutRef.current = null;
    }
    
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  };
  
  const handleContinueSession = () => {
    // Clear all timers first
    clearAllTimers();
    
    // Reset the idle timer in AuthContext
    resetIdleTimer();
    
    // Hide the modal
    setShowModal(false);
    
    // Reset countdown to 60 seconds for next time
    setCountdown(60);
  };
  
  if (!showModal) return null;

  return (
    <Sheet
      open={showModal}
      onClose={handleContinueSession}
      dismissible={false}
      title="Are you still there?"
      footer={
        <Button tone="gold" full onClick={handleContinueSession}>
          Stay signed in
        </Button>
      }
    >
      <p className="text-[17px] leading-relaxed text-soot-2">
        You have not used Njangi for a while. To keep your account safe, you will be signed out in{' '}
        <span className="font-semibold tabular-nums text-soot">{countdown} seconds</span>.
      </p>
    </Sheet>
  );
}
