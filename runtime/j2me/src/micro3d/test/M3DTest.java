import com.mascotcapsule.micro3d.v3.AffineTrans;
import com.mascotcapsule.micro3d.v3.Effect3D;
import com.mascotcapsule.micro3d.v3.Figure;
import com.mascotcapsule.micro3d.v3.FigureLayout;
import com.mascotcapsule.micro3d.v3.Graphics3D;
import com.mascotcapsule.micro3d.v3.Light;
import com.mascotcapsule.micro3d.v3.Texture;
import com.mascotcapsule.micro3d.v3.Vector3D;

import java.io.ByteArrayOutputStream;

import javax.microedition.lcdui.Canvas;
import javax.microedition.lcdui.Display;
import javax.microedition.lcdui.Graphics;
import javax.microedition.lcdui.Image;
import javax.microedition.midlet.MIDlet;

/**
 * Minimal Mascot Capsule v3 scene for browser checks of the micro3d port:
 * a textured MBAC figure (built in code), lit / toon / sphere-mapped primitives,
 * a color-keyed quad, point sprites, lines and a command list with its own lights.
 * 3D is bound to a clip smaller than the canvas; the 2D frame outside must survive.
 */
public class M3DTest extends MIDlet implements Runnable {
	private final Graphics3D g3d = new Graphics3D();
	private Canvas canvas;
	private Figure cube;
	private Texture checker;
	private Texture sphere;
	private String error;
	private volatile boolean running;
	private Image frame;

	protected void startApp() {
		if (canvas == null) {
			try {
				checker = new Texture(bmp(true), true);
				sphere = new Texture(bmp(false), false);
				cube = new Figure(mbacCube());
				cube.setTexture(checker);
			} catch (Throwable t) {
				error = "init: " + t;
			}
			canvas = new Canvas() {
				protected void paint(Graphics g) {
					int w = getWidth(), h = getHeight();
					if (frame == null) {
						frame = Image.createImage(w, h);
					}
					draw(frame.getGraphics(), w, h);
					g.drawImage(frame, 0, 0, Graphics.TOP | Graphics.LEFT);
					// read back a few pixels so the result can be compared as numbers
					g.setColor(0xFFFFFF);
					g.drawString("out " + px(4, 30) + " in " + px(20, 44), 6, h - 24, Graphics.TOP | Graphics.LEFT);
				}
			};
			canvas.setFullScreenMode(true);
		}
		Display.getDisplay(this).setCurrent(canvas);
		running = true;
		new Thread(this).start();
	}

	protected void pauseApp() {
		running = false;
	}

	protected void destroyApp(boolean unconditional) {
		running = false;
	}

	public void run() {
		while (running) {
			canvas.repaint();
			canvas.serviceRepaints();
			try {
				Thread.sleep(50);
			} catch (InterruptedException e) {
				return;
			}
		}
	}

	private String px(int x, int y) {
		int[] p = new int[1];
		frame.getRGB(p, 0, 1, x, y, 1, 1);
		return Integer.toHexString(p[0] & 0xFFFFFF);
	}

	void draw(Graphics g, int w, int h) {
		g.setClip(0, 0, w, h);
		g.setColor(0x203060);
		g.fillRect(0, 0, w, h);
		g.setColor(0xFFFF00);
		g.drawRect(2, 2, w - 5, h - 5);
		g.drawString("2D OUTSIDE CLIP", 6, 6, Graphics.TOP | Graphics.LEFT);
		int cx = 16, cy = 40, cw = w - 32, ch = h - 120;
		g.setColor(0x406040);
		g.fillRect(cx, cy, cw, ch);
		g.setClip(cx, cy, cw, ch);
		if (error == null) {
			try {
				render(g, cx, cy, cw, ch);
			} catch (Throwable t) {
				error = "render: " + t;
			}
		}
		g.setClip(0, 0, w, h);
		g.setColor(0xFFFFFF);
		g.drawString(error == null ? "2D AFTER RELEASE" : error, 6, h - 40, Graphics.TOP | Graphics.LEFT);
	}

	private void render(Graphics g, int cx, int cy, int cw, int ch) {
		g3d.bind(g);
		try {
			FigureLayout layout = new FigureLayout();
			layout.setPerspective(10, 8000, 600);
			AffineTrans view = new AffineTrans();
			view.setIdentity();
			layout.setAffineTrans(view);

			// textured cube (MBAC v2), upper left
			AffineTrans rot = new AffineTrans();
			rot.setRotationY(300);
			AffineTrans rx = new AffineTrans();
			rx.setRotationX(200);
			rot.mul(rx);
			rot.m03 = -110;
			rot.m13 = -90;
			rot.m23 = 700;
			layout.setAffineTrans(rot);
			layout.setCenter(cx + cw / 2, cy + ch / 2);
			g3d.renderFigure(cube, 0, 0, layout, new Effect3D(null, Effect3D.NORMAL_SHADING, false, null));

			// same figure drawn immediately (drawFigure), small, top middle
			rot.m03 = 20;
			rot.m13 = -200;
			rot.m23 = 1400;
			g3d.drawFigure(cube, 0, 0, layout, new Effect3D(null, Effect3D.NORMAL_SHADING, false, null));

			layout.setAffineTrans(view);
			Light light = new Light(new Vector3D(-2000, -2000, 3000), 3000, 1200);

			// lit, sphere-mapped triangles, upper right
			int[] tri = {
					60, -160, 600, 180, -160, 600, 60, -40, 650,
					180, -160, 600, 180, -40, 650, 60, -40, 650};
			int[] triN = {0, -1500, -3800, 1500, 0, -3800};
			int[] triC = {0xFF4040, 0x40FF40};
			int cmd = Graphics3D.PRIMITVE_TRIANGLES | Graphics3D.PDATA_NORMAL_PER_FACE
					| Graphics3D.PDATA_COLOR_PER_FACE | Graphics3D.PATTR_LIGHTING | Graphics3D.PATTR_SPHERE_MAP;
			g3d.renderPrimitives(null, 0, 0, layout, new Effect3D(light, Effect3D.NORMAL_SHADING, false, sphere),
					cmd, 2, tri, triN, new int[1], triC);

			// toon-shaded triangle, middle right
			int[] toon = {60, 0, 600, 200, 20, 600, 100, 120, 600};
			Effect3D toonFx = new Effect3D(light, Effect3D.TOON_SHADING, false, null);
			toonFx.setToonParams(128, 255, 60);
			g3d.renderPrimitives(null, 0, 0, layout, toonFx,
					Graphics3D.PRIMITVE_TRIANGLES | Graphics3D.PDATA_NORMAL_PER_FACE
							| Graphics3D.PDATA_COLOR_PER_COMMAND | Graphics3D.PATTR_LIGHTING,
					1, toon, new int[]{-1200, -1200, -3600}, new int[1], new int[]{0x8080FF});

			// color-keyed textured quad, lower left
			int[] quad = {-220, 60, 600, -80, 60, 600, -80, 200, 600, -220, 200, 600};
			int[] uv = {0, 0, 63, 0, 63, 63, 0, 63};
			g3d.renderPrimitives(checker, 0, 0, layout, new Effect3D(),
					Graphics3D.PRIMITVE_QUADS | Graphics3D.PDATA_TEXURE_COORD | Graphics3D.PATTR_COLORKEY,
					1, quad, new int[1], uv, new int[1]);

			// point sprites, bottom middle
			int[] pts = {-30, 170, 600, 30, 190, 600};
			int[] ps = {64, 64, 0, 0, 0, 32, 32,
					Graphics3D.POINT_SPRITE_LOCAL_SIZE | Graphics3D.POINT_SPRITE_PERSPECTIVE};
			g3d.renderPrimitives(checker, 0, 0, layout, new Effect3D(),
					Graphics3D.PRIMITVE_POINT_SPRITES | Graphics3D.PDATA_POINT_SPRITE_PARAMS_PER_CMD
							| Graphics3D.PATTR_COLORKEY,
					2, pts, new int[1], ps, new int[1]);

			// lines, across the bottom
			int[] lines = {-240, 230, 600, 240, 230, 600, -240, 240, 600, 240, 250, 600};
			g3d.renderPrimitives(null, 0, 0, layout, new Effect3D(),
					Graphics3D.PRIMITVE_LINES | Graphics3D.PDATA_COLOR_PER_FACE,
					2, lines, new int[1], new int[1], new int[]{0xFFFFFF, 0xFF00FF});

			// command list with its own ambient / directional light, lower right
			int[] list = {
					Graphics3D.COMMAND_LIST_VERSION_1_0,
					Graphics3D.COMMAND_AMBIENT_LIGHT, 2048,
					Graphics3D.COMMAND_DIRECTION_LIGHT, 0, 0, 4096, 2048,
					Graphics3D.COMMAND_ATTRIBUTE | Graphics3D.ENV_ATTR_LIGHTING,
					Graphics3D.PRIMITVE_TRIANGLES | Graphics3D.PDATA_NORMAL_PER_FACE
							| Graphics3D.PDATA_COLOR_PER_FACE | Graphics3D.PATTR_LIGHTING | (1 << 16),
					90, 60, 600, 230, 60, 600, 160, 200, 600,
					0, 0, -4096,
					0xFFFFFF,
					Graphics3D.COMMAND_END};
			g3d.drawCommandList(new Texture[]{checker}, 0, 0, layout, new Effect3D(), list);
			g3d.flush();
		} finally {
			g3d.release(g);
		}
	}

	/** 8-bit BMP, 64x64: checker (index 0 = color key) or a sphere-map gradient. */
	private static byte[] bmp(boolean checker) {
		int w = 64, h = 64;
		ByteArrayOutputStream o = new ByteArrayOutputStream();
		int dataOffset = 14 + 40 + 256 * 4;
		o.write('B');
		o.write('M');
		le32(o, dataOffset + w * h);
		le32(o, 0);
		le32(o, dataOffset);
		le32(o, 40);
		le32(o, w);
		le32(o, h);
		le16(o, 1);
		le16(o, 8);
		le32(o, 0);
		le32(o, w * h);
		le32(o, 2835);
		le32(o, 2835);
		le32(o, 256);
		le32(o, 0);
		for (int i = 0; i < 256; i++) {
			int rgb;
			if (checker) {
				rgb = i == 0 ? 0xFF00FF : i == 1 ? 0xE03020 : i == 2 ? 0xF0F0F0 : 0xFF00FF;
			} else {
				rgb = (i << 16) | (i << 8) | i;
			}
			o.write(rgb & 0xFF);
			o.write((rgb >> 8) & 0xFF);
			o.write((rgb >> 16) & 0xFF);
			o.write(0);
		}
		for (int y = 0; y < h; y++) {
			for (int x = 0; x < w; x++) {
				int v;
				if (checker) {
					// index 3 repeats the color-key color: it must stay opaque
					v = ((x >> 3) + (y >> 3)) % 4;
				} else {
					int dx = x - 32, dy = y - 32;
					int d = 255 - (dx * dx + dy * dy) / 4;
					v = d < 0 ? 0 : d;
				}
				o.write(v);
			}
		}
		return o.toByteArray();
	}

	/** MBAC v2 cube: 8 vertices, 6 double-faced textured quads (top one color-keyed), 1 bone. */
	private static byte[] mbacCube() {
		ByteArrayOutputStream o = new ByteArrayOutputStream();
		o.write('M');
		o.write('B');
		o.write(2);
		o.write(0);
		le16(o, 8);
		le16(o, 0);
		le16(o, 6);
		le16(o, 1);
		int s = 80;
		int[][] v = {{-s, -s, -s}, {s, -s, -s}, {-s, s, -s}, {s, s, -s},
				{-s, -s, s}, {s, -s, s}, {-s, s, s}, {s, s, s}};
		for (int i = 0; i < 8; i++) {
			le16(o, v[i][0]);
			le16(o, v[i][1]);
			le16(o, v[i][2]);
		}
		int[][] q = {{0, 1, 2, 3}, {5, 4, 7, 6}, {4, 0, 6, 2}, {1, 5, 3, 7}, {4, 5, 0, 1}, {2, 3, 6, 7}};
		for (int i = 0; i < 6; i++) {
			le16(o, i == 4 ? 7 : 5); // 1 = quad, 2 = color key, 4 = double face
			for (int k = 0; k < 4; k++) {
				le16(o, q[i][k]);
			}
			o.write(0);
			o.write(0);
			o.write(63);
			o.write(0);
			o.write(0);
			o.write(63);
			o.write(63);
			o.write(63);
		}
		le16(o, 8);
		le16(o, -1);
		int[] m = {4096, 0, 0, 0, 0, 4096, 0, 0, 0, 0, 4096, 0};
		for (int i = 0; i < 12; i++) {
			le16(o, m[i]);
		}
		return o.toByteArray();
	}

	private static void le16(ByteArrayOutputStream o, int v) {
		o.write(v & 0xFF);
		o.write((v >> 8) & 0xFF);
	}

	private static void le32(ByteArrayOutputStream o, int v) {
		le16(o, v);
		le16(o, v >> 16);
	}
}
