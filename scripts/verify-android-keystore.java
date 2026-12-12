import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.Key;
import java.security.KeyStore;
import java.security.PrivateKey;

class VerifyAndroidKeystore {
    public static void main(String[] args) {
        try {
            verify();
            System.out.println("Android release keystore and signing credentials are valid.");
        } catch (VerificationException error) {
            System.err.println("Android release signing configuration is invalid. " + error.getMessage());
            System.exit(1);
        }
    }

    private static void verify() throws VerificationException {
        KeyStore keystore;
        try {
            keystore = KeyStore.getInstance(KeyStore.getDefaultType());
        } catch (Exception error) {
            throw new VerificationException("The Java runtime cannot read the configured keystore format.");
        }
        Path keystorePath;
        try {
            keystorePath = Path.of(requiredEnvironmentVariable("RELEASE_KEYSTORE_FILE"));
        } catch (Exception error) {
            throw new VerificationException("The decoded keystore file is unavailable.");
        }

        String storePassword;
        try {
            storePassword = requiredEnvironmentVariable("ANDROID_KEYSTORE_PASSWORD");
            try (InputStream input = Files.newInputStream(keystorePath)) {
                keystore.load(input, storePassword.toCharArray());
            }
        } catch (Exception error) {
            throw new VerificationException(
                    "Check the ANDROID_KEYSTORE_BASE64 and ANDROID_KEYSTORE_PASSWORD Actions secrets.");
        }

        String alias;
        try {
            alias = requiredEnvironmentVariable("ANDROID_KEY_ALIAS");
        } catch (Exception error) {
            throw new VerificationException("Check the ANDROID_KEY_ALIAS Actions secret.");
        }
        boolean keyEntry;
        try {
            keyEntry = keystore.isKeyEntry(alias);
        } catch (Exception error) {
            throw new VerificationException("The keystore could not check the configured alias.");
        }
        if (!keyEntry) {
            throw new VerificationException("ANDROID_KEY_ALIAS does not identify a private signing key.");
        }

        Key key;
        try {
            key = keystore.getKey(alias, requiredEnvironmentVariable("ANDROID_KEY_PASSWORD").toCharArray());
        } catch (Exception error) {
            throw new VerificationException("Check the ANDROID_KEY_PASSWORD Actions secret.");
        }
        if (!(key instanceof PrivateKey)) {
            throw new VerificationException("ANDROID_KEY_ALIAS does not identify a private signing key.");
        }
    }

    private static String requiredEnvironmentVariable(String name) {
        String value = System.getenv(name);
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("A required environment variable is missing.");
        }
        return value;
    }

    private static class VerificationException extends Exception {
        VerificationException(String message) {
            super(message);
        }
    }
}
