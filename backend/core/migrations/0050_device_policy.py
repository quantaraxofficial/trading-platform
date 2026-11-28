from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0049_prop_programs")]
    operations = [
        migrations.AddField("traderprofile", "device_policy", models.CharField(blank=True, default="", max_length=10, verbose_name="Device login", choices=[
            ("", "Site default"), ("multiple", "Multiple devices (up to the number below)"),
            ("single", "One at a time (a new sign-in signs the other device out)"), ("strict", "One device only (tied to the first device it signs in on)")])),
        migrations.AddField("traderprofile", "max_devices", models.PositiveSmallIntegerField(default=0, verbose_name="Up to how many devices",
            help_text="With 'Multiple devices': how many may be signed in at once (0: no limit)")),
        migrations.AddField("traderprofile", "bound_device", models.CharField(blank=True, default="", max_length=64, verbose_name="Bound device",
            help_text="With 'One device only': the device it's tied to. Clear it to let the next device that signs in take its place.")),
    ]
