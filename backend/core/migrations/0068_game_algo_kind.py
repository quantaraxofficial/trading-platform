from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0067_game_member_camera')]
    operations = [
        migrations.AlterField(model_name='tradinggame', name='kind', field=models.CharField(
            choices=[('trade', 'Trading'), ('predict', 'Prediction'), ('algo', 'Algo')], default='trade', max_length=10)),
    ]
