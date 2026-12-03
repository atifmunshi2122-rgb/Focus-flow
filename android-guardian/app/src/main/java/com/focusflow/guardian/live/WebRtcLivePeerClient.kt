package com.focusflow.guardian.live

import android.content.Context
import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.DataChannel
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.RtpSender
import org.webrtc.RtpTransceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoCapturer
import org.webrtc.VideoSink
import org.webrtc.VideoSource
import org.webrtc.VideoTrack
import org.webrtc.audio.JavaAudioDeviceModule

/**
 * WebRTC peer client for Guardian Live View (Screen Share, Camera View, and Microphone Audio).
 * Microphone AudioDeviceModule is only initialized when enableAudioCapture = true.
 */
class WebRtcLivePeerClient(
    private val context: Context,
    iceServers: List<IceServerConfig>,
    private val onLocalOfferSdp: (String) -> Unit,
    private val onLocalIceCandidate: (String) -> Unit,
    private val onConnectionStateChanged: (PeerConnection.PeerConnectionState) -> Unit,
    enableAudioCapture: Boolean = false,
    private val onAudioCaptureError: ((String) -> Unit)? = null
) {
    val eglBase: EglBase = EglBase.create()
    private val factory: PeerConnectionFactory
    private var peerConnection: PeerConnection?
    private var surfaceHelper: SurfaceTextureHelper? = null
    private var videoSource: VideoSource? = null
    private var videoTrack: VideoTrack? = null
    private var videoCapturer: VideoCapturer? = null
    private var videoSender: RtpSender? = null
    private var audioDeviceModule: JavaAudioDeviceModule? = null
    private var audioSource: AudioSource? = null
    private var audioTrack: AudioTrack? = null
    private val pendingRemoteIce = mutableListOf<IceCandidate>()
    private var hasRemoteDescription = false
    private var disposed = false

    init {
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions.builder(context.applicationContext)
                .createInitializationOptions()
        )
        val factoryBuilder = PeerConnectionFactory.builder()
            .setVideoEncoderFactory(DefaultVideoEncoderFactory(eglBase.eglBaseContext, true, true))
            .setVideoDecoderFactory(DefaultVideoDecoderFactory(eglBase.eglBaseContext))
        if (enableAudioCapture) {
            val adm = JavaAudioDeviceModule.builder(context.applicationContext)
                .setUseHardwareAcousticEchoCanceler(true)
                .setUseHardwareNoiseSuppressor(true)
                .setAudioRecordErrorCallback(object : JavaAudioDeviceModule.AudioRecordErrorCallback {
                    override fun onWebRtcAudioRecordInitError(errorMessage: String?) {
                        onAudioCaptureError?.invoke("audio_record_init_error")
                    }
                    override fun onWebRtcAudioRecordStartError(
                        errorCode: JavaAudioDeviceModule.AudioRecordStartErrorCode?,
                        errorMessage: String?
                    ) {
                        onAudioCaptureError?.invoke("audio_record_start_error")
                    }
                    override fun onWebRtcAudioRecordError(errorMessage: String?) {
                        onAudioCaptureError?.invoke("audio_record_error")
                    }
                })
                .createAudioDeviceModule()
            adm.setMicrophoneMute(false)
            audioDeviceModule = adm
            factoryBuilder.setAudioDeviceModule(adm)
        }
        factory = factoryBuilder.createPeerConnectionFactory()

        val rtcServers = iceServers.map { cfg ->
            val builder = PeerConnection.IceServer.builder(cfg.urls)
            if (!cfg.username.isNullOrBlank()) builder.setUsername(cfg.username)
            if (!cfg.credential.isNullOrBlank()) builder.setPassword(cfg.credential)
            builder.createIceServer()
        }

        val rtcConfig = PeerConnection.RTCConfiguration(rtcServers).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
        }

        peerConnection = factory.createPeerConnection(
            rtcConfig,
            object : PeerConnection.Observer {
                override fun onIceCandidate(candidate: IceCandidate) {
                    val json = """{"candidate":${org.json.JSONObject.quote(candidate.sdp)},"sdpMid":${org.json.JSONObject.quote(candidate.sdpMid ?: "0")},"sdpMLineIndex":${candidate.sdpMLineIndex}}"""
                    onLocalIceCandidate(json)
                }

                override fun onConnectionChange(newState: PeerConnection.PeerConnectionState) {
                    onConnectionStateChanged(newState)
                }

                override fun onSignalingChange(state: PeerConnection.SignalingState?) {}
                override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {}
                override fun onIceConnectionReceivingChange(receiving: Boolean) {}
                override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) {}
                override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) {}
                override fun onAddStream(stream: MediaStream?) {}
                override fun onRemoveStream(stream: MediaStream?) {}
                override fun onDataChannel(dc: DataChannel?) {}
                override fun onRenegotiationNeeded() {}
                override fun onAddTrack(receiver: RtpReceiver?, streams: Array<out MediaStream>?) {}
                override fun onTrack(transceiver: RtpTransceiver?) {}
            }
        )
    }

    fun startVideoCapture(
        capturer: VideoCapturer,
        quality: StreamQualityConfig,
        isScreencast: Boolean,
        localPreviewSink: VideoSink? = null
    ) {
        if (disposed) return
        videoCapturer = capturer
        surfaceHelper = SurfaceTextureHelper.create("GuardianCaptureThread", eglBase.eglBaseContext)
        videoSource = factory.createVideoSource(isScreencast)
        capturer.initialize(surfaceHelper, context.applicationContext, videoSource!!.capturerObserver)
        capturer.startCapture(quality.width, quality.height, quality.fps)

        videoTrack = factory.createVideoTrack("guardian_video_0", videoSource).apply {
            setEnabled(true)
            if (localPreviewSink != null) addSink(localPreviewSink)
        }
        videoSender = peerConnection?.addTrack(videoTrack, listOf("guardian_stream"))
        applyMaxBitrate(quality.maxBitrateKbps)
    }

    fun applyMaxBitrate(maxBitrateKbps: Int) {
        val sender = videoSender ?: return
        val params = sender.parameters
        params.encodings.forEach { enc ->
            enc.maxBitrateBps = maxBitrateKbps * 1000
        }
        sender.parameters = params
    }

    fun createAndSendOffer(iceRestart: Boolean = false) {
        val pc = peerConnection ?: return
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "false"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"))
            if (iceRestart) {
                mandatory.add(MediaConstraints.KeyValuePair("IceRestart", "true"))
            }
        }
        pc.createOffer(
            object : SdpObserver {
                override fun onCreateSuccess(sdp: SessionDescription) {
                    pc.setLocalDescription(
                        object : SdpObserver {
                            override fun onSetSuccess() {
                                val json = """{"type":"offer","sdp":${org.json.JSONObject.quote(sdp.description)}}"""
                                onLocalOfferSdp(json)
                            }
                            override fun onCreateSuccess(p0: SessionDescription?) {}
                            override fun onCreateFailure(p0: String?) {}
                            override fun onSetFailure(p0: String?) {}
                        },
                        sdp
                    )
                }
                override fun onSetSuccess() {}
                override fun onCreateFailure(p0: String?) {}
                override fun onSetFailure(p0: String?) {}
            },
            constraints
        )
    }

    fun applyRemoteAnswer(sdpDescription: String) {
        val pc = peerConnection ?: return
        val answer = SessionDescription(SessionDescription.Type.ANSWER, sdpDescription)
        pc.setRemoteDescription(
            object : SdpObserver {
                override fun onSetSuccess() {
                    hasRemoteDescription = true
                    pendingRemoteIce.forEach { pc.addIceCandidate(it) }
                    pendingRemoteIce.clear()
                }
                override fun onCreateSuccess(p0: SessionDescription?) {}
                override fun onCreateFailure(p0: String?) {}
                override fun onSetFailure(p0: String?) {}
            },
            answer
        )
    }

    fun startAudioCapture(enabled: Boolean = true) {
        if (disposed) return
        val audioConstraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("googEchoCancellation", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("googNoiseSuppression", "true"))
        }
        audioSource = factory.createAudioSource(audioConstraints)
        audioTrack = factory.createAudioTrack("guardian_audio_0", audioSource).apply {
            setEnabled(enabled)
        }
        peerConnection?.addTrack(audioTrack, listOf("guardian_audio_stream"))
    }

    fun setAudioEnabled(enabled: Boolean) {
        audioTrack?.setEnabled(enabled)
    }

    fun addRemoteIceCandidate(sdpMid: String, sdpMLineIndex: Int, candidateSdp: String) {
        val candidate = IceCandidate(sdpMid, sdpMLineIndex, candidateSdp)
        val pc = peerConnection ?: return
        if (hasRemoteDescription) {
            pc.addIceCandidate(candidate)
        } else {
            pendingRemoteIce.add(candidate)
        }
    }

    fun dispose() {
        if (disposed) return
        disposed = true
        try {
            videoCapturer?.stopCapture()
        } catch (_: Exception) {}
        try {
            videoCapturer?.dispose()
        } catch (_: Exception) {}
        videoCapturer = null
        try {
            videoTrack?.dispose()
        } catch (_: Exception) {}
        videoTrack = null
        try {
            videoSource?.dispose()
        } catch (_: Exception) {}
        videoSource = null
        try {
            surfaceHelper?.dispose()
        } catch (_: Exception) {}
        surfaceHelper = null
        try {
            audioTrack?.dispose()
        } catch (_: Exception) {}
        audioTrack = null
        try {
            audioSource?.dispose()
        } catch (_: Exception) {}
        audioSource = null
        try {
            audioDeviceModule?.release()
        } catch (_: Exception) {}
        audioDeviceModule = null
        try {
            peerConnection?.close()
            peerConnection?.dispose()
        } catch (_: Exception) {}
        peerConnection = null
        try {
            factory.dispose()
        } catch (_: Exception) {}
        try {
            eglBase.release()
        } catch (_: Exception) {}
    }
}
