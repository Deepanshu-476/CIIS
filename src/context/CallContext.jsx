import { accountStorage } from '../utils/authSession';
import React, { createContext, useContext, useMemo, useRef } from "react";
import CallOverlay from "../chat/CallOverlay";
import { useSocket } from "./SocketContext";

const CallContext = createContext({
  startCall: () => {},
  joinMeeting: () => Promise.resolve({ success: false }),
});

export const useCall = () => useContext(CallContext);

const getStoredUser = () => {
  try {
    return JSON.parse(accountStorage.getItem("user") || accountStorage.getItem("superAdmin")) || {};
  } catch {
    return {};
  }
};

export const CallProvider = ({ children }) => {
  const callOverlayRef = useRef(null);
  const socket = useSocket()?.socket;
  const currentUser = useMemo(() => getStoredUser(), []);
  const value = useMemo(() => ({
    startCall: (callType, user) => {
      callOverlayRef.current?.startCall(callType, user);
    },
    rejoinCall: (callInfo) => {
      callOverlayRef.current?.rejoinCall(callInfo);
    },
    joinMeeting: (meetingInfo) => (
      callOverlayRef.current?.joinMeeting
        ? callOverlayRef.current.joinMeeting(meetingInfo)
        : Promise.resolve({ success: false, message: "Calling is not ready yet. Please try again." })
    ),
    getActiveCall: () => callOverlayRef.current?.getActiveCall(),
  }), []);

  return (
    <CallContext.Provider value={value}>
      {children}
      <CallOverlay
        ref={callOverlayRef}
        socket={socket}
        currentUser={currentUser}
      />
    </CallContext.Provider>
  );
};
