/*
 * Copyright 2020-2023 Yury Kharchenko
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Modified for the web J2ME runtime of this project, see NOTICE.
 */

package ru.woesss.j2me.micro3d;

import android.graphics.Bitmap;

import java.nio.ByteBuffer;
import java.nio.FloatBuffer;

import javax.microedition.lcdui.Graphics;

public class Utils {
	static final String TAG = "micro3d";

	static void getSpriteVertex(float[] vertex, float angle, float halfW, float halfH) {
		angle *= MathUtil.TO_RADIANS;
		float sin = (float) Math.sin(angle);
		float cos = (float) Math.cos(angle);
		float x = vertex[0];
		float y = vertex[1];
		float z = vertex[2];
		float w = vertex[3];
		vertex[0] = -halfW * cos + halfH * -sin + x;
		vertex[1] = -halfW * sin + halfH *  cos + y;
		vertex[2] = z;
		vertex[3] = w;
		float bx = -halfW * cos + -halfH * -sin + x;
		float by = -halfW * sin + -halfH *  cos + y;
		vertex[4] = bx;
		vertex[5] = by;
		vertex[6] = z;
		vertex[7] = w;
		float cx = halfW * cos + halfH * -sin + x;
		float cy = halfW * sin + halfH *  cos + y;
		vertex[8] = cx;
		vertex[9] = cy;
		vertex[10] = z;
		vertex[11] = w;
		vertex[12] = cx;
		vertex[13] = cy;
		vertex[14] = z;
		vertex[15] = w;
		vertex[16] = bx;
		vertex[17] = by;
		vertex[18] = z;
		vertex[19] = w;
		vertex[20] = halfW * cos + -halfH * -sin + x;
		vertex[21] = halfW * sin + -halfH *  cos + y;
		vertex[22] = z;
		vertex[23] = w;
	}

	public static void multiplyMV(float[] v, float[] m) {
		float x = v[4];
		float y = v[5];
		float z = v[6];
		float w = v[7];
		v[0] = x * m[0] + y * m[4] + z * m[ 8] + w * m[12];
		v[1] = x * m[1] + y * m[5] + z * m[ 9] + w * m[13];
		v[2] = x * m[2] + y * m[6] + z * m[10] + w * m[14];
		v[3] = x * m[3] + y * m[7] + z * m[11] + w * m[15];
	}

	// The natives below are implemented in bld/micro3d.js (JNI in upstream).
	private static native void fill0(float[] buffer, float[] vertices, int[] indices);

	private static native void transform0(float[] srcVertices, float[] dstVertices,
										  float[] srcNormals, float[] dstNormals,
										  byte[] bones, float[] actionMatrices);

	private static native void readPixels0(int x, int y, int width, int height, Object graphics);

	static native int targetSize(Graphics graphics, boolean height);

	static native void resize(int width, int height);

	static native void clearGraphics(Graphics graphics, int x, int y, int width, int height);

	static native String asset(String name);

	static void fillBuffer(FloatBuffer buffer, FloatBuffer vertices, int[] indices) {
		fill0(buffer.array(), vertices.array(), indices);
	}

	static void transform(FloatBuffer srcVertices, FloatBuffer dstVertices,
						  FloatBuffer srcNormals, FloatBuffer dstNormals,
						  ByteBuffer boneMatrices, float[] actionMatrices) {
		transform0(srcVertices.array(), dstVertices.array(),
				srcNormals == null ? null : srcNormals.array(),
				dstNormals == null ? null : dstNormals.array(),
				boneMatrices.array(), actionMatrices);
	}

	static void glReadPixels(int x, int y, int width, int height, Bitmap bitmapBuffer) {
		readPixels0(x, y, width, height, bitmapBuffer.graphics);
	}

	static byte[] getResourceAsBytes(String name) {
		java.io.InputStream in = Utils.class.getResourceAsStream(name.startsWith("/") ? name : "/" + name);
		if (in == null) {
			return null;
		}
		try {
			java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
			byte[] buf = new byte[4096];
			int n;
			while ((n = in.read(buf)) > 0) {
				out.write(buf, 0, n);
			}
			return out.toByteArray();
		} catch (java.io.IOException e) {
			return null;
		} finally {
			try {
				in.close();
			} catch (java.io.IOException ignored) {
			}
		}
	}
}
