// android/app/src/main/java/com/phlixmobile/discovery/PhlixDiscoveryModule.kt
//
// S-monce-027 (finding mobile-once-028): the LAN multicast pump behind
// "Nearby servers". The iOS twin is
// ios/LocalPods/PhlixPlayer/PhlixDiscovery.swift (+ .m bridge); the JS seam is
// src/native/PhlixDiscovery.ts and the contract it must match byte-for-byte is
// PhlixDiscoveryInterface in src/native/types.ts.
//
// DUMB BY DESIGN: the native arm owns only the socket. Every protocol byte is
// produced and consumed in JS (src/services/discovery/**). It binds one
// EPHEMERAL UDP socket PER PROTOCOL ARM, joins that arm's multicast group,
// sends the request payload to group:port, then collects every inbound
// datagram for the ARM'S OWN SLICE of the window and closes. It parses
// nothing. That split is what keeps the whole protocol surface unit-testable
// on node and adds no socket dependency to package.json.
//
// Window law (S-monce-027 round 1): every arm gets its OWN deadline —
// arm i collects until start + timeoutMs·(i+1)/n. One deadline shared by a
// sequential send→collect loop starves every arm after the first: the SSDP
// collect consumes the whole window and the mDNS query would be sent only
// after it closed, so the arm could never round-trip. Separate sockets per
// arm additionally route each arm's unicast replies to the socket that asked,
// so a datagram can never be tagged with the wrong protocol.
//
// Why ephemeral (bind port 0), not :1900 / :5353: an SSDP search response is
// delivered UNICAST to the socket's ephemeral source port (RFC 2544 bis §3.2;
// the server's own searcher documents the same,
// phlix-server/src/Dlna/SsdpAdvertiser.php:232 — it binds 0.0.0.0:1900 only to
// ANSWER, not to search). Binding a well-known port here would collide with
// any other responder on the box and buy nothing for a client that only
// searches.
//
// Android multicast note: receiving on the group needs the WIFI_MULTICAST
// lock held for the window on some OEM stacks when the app is backgrounded; a
// foreground login screen holds the Wi-Fi normally, so the pump does not grab
// the lock. The on-device leg is recorded OWED as DV-004 in
// docs/device-verification.md — no emulator/device run happens in this venue
// (E3-native convention; this file is compile-gated by `build:android:debug`
// only).
package com.phlixmobile.discovery

import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.InetAddress
import java.net.MulticastSocket
import java.util.concurrent.Executors

class PhlixDiscoveryModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "PhlixDiscovery"

    companion object {
        /** Cap the collected datagrams so a chatty segment cannot OOM the app. */
        private const val MAX_DATAGRAMS = 200
        private const val MAX_DATAGRAM_BYTES = 2048
    }

    @ReactMethod
    fun runProbe(requestsJson: String, timeoutMs: Int, promise: Promise) {
        // One worker thread owns the whole window; the RN bridge thread is
        // never blocked on a socket read.
        Executors.newSingleThreadExecutor().execute {
            val requests = parseRequests(requestsJson)
                ?: run {
                    promise.reject("E_DISCOVERY_ARGS", "requestsJson is not a valid array")
                    return@execute
                }
            try {
                val start = System.currentTimeMillis()
                val captured = JSONArray()
                val n = requests.size

                for ((i, req) in requests.withIndex()) {
                    // Window law: arm i gets its OWN deadline —
                    // start + timeoutMs·(i+1)/n — so the SSDP collect can no
                    // longer consume the whole window and starve the mDNS
                    // query (the round-1 defect: one shared deadline meant
                    // mDNS was sent only after the window had already closed).
                    val armDeadline = start + timeoutMs.toLong() * (i + 1) / n
                    // Ephemeral bind (port 0) per arm: the search response /
                    // QU answer is delivered UNICAST back to whatever source
                    // port sent the request, so binding a well-known port
                    // would only collide — and a socket per arm keeps each
                    // reply tagged with the protocol that asked for it.
                    val socket = try {
                        MulticastSocket(0)
                    } catch (e: Exception) {
                        continue // this arm is dead; the other still runs
                    }
                    val group = try {
                        InetAddress.getByName(req.group)
                    } catch (e: Exception) {
                        try {
                            socket.close()
                        } catch (_: Exception) {
                        }
                        continue
                    }
                    try {
                        socket.timeToLive = 2 // LAN-scoped; never leaves the segment
                        socket.soTimeout = 100 // poll the deadline in short slices
                        try {
                            socket.joinGroup(group)
                        } catch (_: Exception) {
                            // A refused join (no route/interface down) is not
                            // fatal: the unicast reply to the ephemeral source
                            // port is the primary path; the join only carries
                            // the periodic multicast NOTIFY.
                        }
                        socket.send(DatagramPacket(req.payload, req.payload.size, group, req.port))
                        collect(socket, req.protocol, armDeadline, captured)
                    } finally {
                        try {
                            socket.leaveGroup(group)
                        } catch (_: Exception) {
                        }
                        try {
                            socket.close()
                        } catch (_: Exception) {
                            // closing a dead socket is not a probe failure
                        }
                    }
                }

                promise.resolve(captured.toString())
            } catch (e: Exception) {
                promise.reject("E_DISCOVERY_NATIVE", "probe failed: ${e.message}")
            }
        }
    }

    /** Drain whatever is already queued on the socket until the deadline. */
    private fun collect(socket: MulticastSocket, protocol: String, deadline: Long, out: JSONArray) {
        val buf = ByteArray(MAX_DATAGRAM_BYTES)
        while (out.length() < MAX_DATAGRAMS && System.currentTimeMillis() < deadline) {
            val packet = DatagramPacket(buf, buf.size)
            try {
                socket.receive(packet)
            } catch (java.net.SocketTimeoutException) {
                continue // soTimeout slice elapsed; re-check the deadline
            } catch (e: Exception) {
                break // socket closed / hard error: stop draining
            }
            val data = Base64.encodeToString(packet.data, packet.offset, packet.length, Base64.NO_WRAP)
            out.put(JSONObject().put("protocol", protocol).put("data", data))
        }
    }

    private data class Req(val protocol: String, val group: String, val port: Int, val payload: ByteArray)

    private fun parseRequests(json: String): List<Req>? {
        return try {
            val arr = JSONArray(json)
            val list = ArrayList<Req>()
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val protocol = o.optString("protocol")
                val group = o.optString("group")
                val port = o.optInt("port")
                val payloadB64 = o.optString("payloadBase64")
                if (protocol != "ssdp" && protocol != "mdns") continue
                if (group.isEmpty() || port < 1 || port > 65535) continue
                // Decode the base64 payload ONCE here and carry the raw bytes;
                // a round-trip through a String would re-encode via UTF-8 and
                // corrupt every byte >= 0x80 (the mDNS wire is full of them).
                val bytes = Base64.decode(payloadB64, Base64.NO_WRAP)
                list.add(Req(protocol, group, port, bytes))
            }
            list
        } catch (e: Exception) {
            null
        }
    }
}
