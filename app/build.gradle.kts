plugins { id("com.android.application") version "8.7.3"; id("org.jetbrains.kotlin.android") version "2.0.21" }
android {
    namespace = "app.folio"
    compileSdk = 35
    defaultConfig { applicationId = "app.folio.suite"; minSdk = 26; targetSdk = 34; versionCode = 17; versionName = "0.5.2" }
    // Keep asset files and folders that start with "_"
    androidResources { noCompress += listOf("wasm", "br"); ignoreAssetsPattern = "!.svn:!.git:!CVS" }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
dependencies { implementation("androidx.core:core-ktx:1.13.1"); implementation("androidx.webkit:webkit:1.12.1"); implementation("com.google.android.gms:play-services-mlkit-document-scanner:16.0.0-beta1") }
